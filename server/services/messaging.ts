import crypto from 'node:crypto';
import { APP_CONFIG } from '../config.ts';
import { db, type DbExecutor } from '../db/adapter.ts';
import { logActivity } from './audit.ts';
import { addDays, diffDays, formatMonthName, formatShortDate, today } from './dates.ts';
import { ensureCycles, formatRs, type FeeCycleRow, type MemberRow, type RecordPaymentResult } from './fees.ts';
import { sendQueuedEmails, sendMessageRowNow } from './mailer.ts';
import { getAllSettings, type AppSettings } from './settings.ts';
import {
  renderEmailHtml,
  renderTemplateText,
  selectOverdueTemplateKey,
  type TemplateVariables,
} from './templates.ts';

export type MessageType = 'pre_due' | 'due_today' | 'overdue' | 'paid_confirmation' | 'manual';

export interface DailyPlanDecision {
  type: 'overdue' | 'pre_due' | 'due_today';
  cycle: FeeCycleRow;
  daysLate?: number;
  amount: number;
  balance: number;
}

export function decideDailyMessageForMember(
  member: Pick<MemberRow, 'status' | 'messages_enabled' | 'messages_start_date' | 'promise_until'>,
  cycles: FeeCycleRow[],
  todayStr: string,
  settings: Pick<AppSettings, 'pre_due_days' | 'overdue_start_days' | 'due_day_nudge_enabled'>
): DailyPlanDecision | null {
  if (member.status !== 'active') return null;
  if (member.messages_enabled !== 1) return null;
  if (member.messages_start_date && member.messages_start_date > todayStr) return null;

  const openCycles = cycles
    .filter((c) => c.status === 'open')
    .sort((a, b) => a.due_date.localeCompare(b.due_date));

  if (openCycles.length === 0) return null;

  const overdueCycles = openCycles.filter((c) => c.due_date < todayStr);
  if (overdueCycles.length > 0) {
    const oldest = overdueCycles[0];
    const daysLate = diffDays(todayStr, oldest.due_date);
    const totalBalance = openCycles
      .filter((c) => c.due_date <= todayStr)
      .reduce((sum, c) => sum + Math.max(0, c.amount_due - c.amount_paid), 0);

    // Overdue beats pre_due; during grace days or active promise, do NOT fall through to pre_due
    if (daysLate < settings.overdue_start_days) return null;
    if (member.promise_until && member.promise_until >= todayStr) return null;

    return {
      type: 'overdue',
      cycle: oldest,
      daysLate,
      amount: Math.max(0, oldest.amount_due - oldest.amount_paid),
      balance: totalBalance,
    };
  }

  const preDueTarget = addDays(todayStr, settings.pre_due_days);
  const preDueCycle = openCycles.find((c) => c.due_date === preDueTarget);
  if (preDueCycle) {
    const amt = Math.max(0, preDueCycle.amount_due - preDueCycle.amount_paid);
    return {
      type: 'pre_due',
      cycle: preDueCycle,
      amount: amt,
      balance: amt,
    };
  }

  if (settings.due_day_nudge_enabled) {
    const dueTodayCycle = openCycles.find((c) => c.due_date === todayStr);
    if (dueTodayCycle) {
      const amt = Math.max(0, dueTodayCycle.amount_due - dueTodayCycle.amount_paid);
      return {
        type: 'due_today',
        cycle: dueTodayCycle,
        amount: amt,
        balance: amt,
      };
    }
  }

  return null;
}

function buildVariables(
  member: MemberRow,
  decision: { amount: number; balance: number; dueDate: string; daysLate?: number; nextDueDate?: string | null },
  settings: AppSettings
): TemplateVariables {
  const firstName = member.full_name.trim().split(/\s+/)[0] || member.full_name;
  return {
    first_name: firstName,
    full_name: member.full_name,
    amount: decision.amount.toLocaleString('en-US'),
    balance: decision.balance.toLocaleString('en-US'),
    due_date: formatShortDate(decision.dueDate),
    days_late: decision.daysLate,
    next_due_date: decision.nextDueDate ? formatShortDate(decision.nextDueDate) : '',
    gym_name: settings.gym_name,
    gym_phone: settings.gym_phone || '',
    manager_name: 'Haroon',
    period: formatMonthName(decision.dueDate),
  };
}

export interface DailyJobResult {
  skipped: boolean;
  reason?: string;
  planned: number;
  sent: number;
  failed: number;
  remainingQueued: number;
  status: 'ok' | 'partial' | 'failed';
}

export async function planAndRunDailyJob(
  dateOverride?: string,
  trigger: 'cron' | 'catchup' | 'manual' | 'scheduler' = 'manual'
): Promise<DailyJobResult> {
  const settings = await getAllSettings();
  const dateStr = dateOverride || today();
  const nowIso = new Date().toISOString();

  // Step 0: Lock via job_runs
  const existingRun = await db.queryOne<{
    id: string;
    status: string | null;
    started_at: string | null;
  }>(`SELECT id, status, started_at FROM job_runs WHERE job = 'daily' AND run_date = ?`, [dateStr]);

  if (existingRun) {
    if (existingRun.status === 'ok' && trigger !== 'manual') {
      return { skipped: true, reason: 'Already completed for this date.', planned: 0, sent: 0, failed: 0, remainingQueued: 0, status: 'ok' };
    }
    if (existingRun.status === 'running' && existingRun.started_at) {
      const ageMs = Date.now() - new Date(existingRun.started_at).getTime();
      if (ageMs < APP_CONFIG.jobLockStaleMinutes * 60 * 1000) {
        return { skipped: true, reason: 'Daily job is currently running.', planned: 0, sent: 0, failed: 0, remainingQueued: 0, status: 'partial' };
      }
    }
    await db.run(
      `UPDATE job_runs SET status = 'running', started_at = ?, trigger = ? WHERE id = ?`,
      [nowIso, trigger, existingRun.id]
    );
  } else {
    await db.run(
      `INSERT INTO job_runs (id, job, run_date, started_at, status, planned, sent, failed, trigger)
       VALUES (?, 'daily', ?, ?, 'running', 0, 0, 0, ?)`,
      [crypto.randomUUID(), dateStr, nowIso, trigger]
    );
  }

  try {
    // Step 1: Master switch
    if (!settings.messaging_enabled) {
      await db.run(
        `UPDATE job_runs SET status = 'ok', finished_at = ?, planned = 0, sent = 0, failed = 0, details = ? WHERE job = 'daily' AND run_date = ?`,
        [new Date().toISOString(), JSON.stringify({ note: 'messaging_enabled is false' }), dateStr]
      );
      return { skipped: false, planned: 0, sent: 0, failed: 0, remainingQueued: 0, status: 'ok' };
    }

    const timeTravelActive = Boolean(settings.dev_date_override);
    const activeMembers = await db.query<MemberRow>(
      `SELECT * FROM members WHERE status = 'active'`
    );

    let plannedCount = 0;

    for (const member of activeMembers) {
      // Step 2: Ensure cycles for messaging-eligible active members
      if (member.messages_enabled === 1 && (!member.messages_start_date || member.messages_start_date <= dateStr)) {
        await ensureCycles(member.id, dateStr);
      }

      // Step 3: Time travel guard — only plan messages for test members
      if (timeTravelActive && member.is_test !== 1) {
        continue;
      }

      const cycles = await db.query<FeeCycleRow>(
        `SELECT * FROM fee_cycles WHERE member_id = ? AND status != 'void' ORDER BY due_date ASC`,
        [member.id]
      );

      // Step 4: Decide ONE message type
      const decision = decideDailyMessageForMember(member, cycles, dateStr, settings);
      if (!decision) continue;

      const tplKey =
        decision.type === 'overdue'
          ? selectOverdueTemplateKey(decision.daysLate ?? 2)
          : decision.type;
      const tpl = settings.templates[tplKey];
      const vars = buildVariables(
        member,
        {
          amount: decision.amount,
          balance: decision.balance,
          dueDate: decision.cycle.due_date,
          daysLate: decision.daysLate,
        },
        settings
      );

      const emailSubject = renderTemplateText(tpl.emailSubject, vars);
      const emailBody = renderTemplateText(tpl.emailBody, vars);
      const emailHtml = renderEmailHtml({
        gymName: settings.gym_name,
        gymAddress: settings.gym_address,
        bodyText: emailBody,
      });
      const waBody = renderTemplateText(tpl.whatsappBody, vars);

      const emailDedupe = `${member.id}|${decision.type}|email|${dateStr}|${decision.cycle.id}`;
      const waDedupe = `${member.id}|${decision.type}|whatsapp|${dateStr}|${decision.cycle.id}`;

      const hasEmail = Boolean(member.email && member.email.includes('@'));
      const emailStatus = !settings.email_enabled
        ? 'skipped'
        : hasEmail
          ? 'queued'
          : 'skipped';
      const emailErr = !settings.email_enabled
        ? 'Email sending disabled'
        : hasEmail
          ? null
          : 'No email address';

      const emailRes = await db.run(
        `INSERT INTO messages (id, dedupe_key, member_id, cycle_id, type, channel, planned_for, status, subject, body, html, to_address, error, attempts, days_late, amount, created_at)
         VALUES (?, ?, ?, ?, ?, 'email', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
         ON CONFLICT (dedupe_key) DO NOTHING`,
        [
          crypto.randomUUID(),
          emailDedupe,
          member.id,
          decision.cycle.id,
          decision.type,
          dateStr,
          emailStatus,
          emailSubject,
          emailBody,
          emailHtml,
          member.email ?? null,
          emailErr,
          decision.daysLate ?? null,
          decision.balance,
          new Date().toISOString(),
        ]
      );

      const hasPhone = Boolean(member.phone);
      const waStatus = hasPhone ? 'pending' : 'skipped';
      const waErr = hasPhone ? null : 'No phone number';

      const waRes = await db.run(
        `INSERT INTO messages (id, dedupe_key, member_id, cycle_id, type, channel, planned_for, status, subject, body, html, to_address, error, attempts, days_late, amount, created_at)
         VALUES (?, ?, ?, ?, ?, 'whatsapp', ?, ?, NULL, ?, NULL, ?, ?, 0, ?, ?, ?)
         ON CONFLICT (dedupe_key) DO NOTHING`,
        [
          crypto.randomUUID(),
          waDedupe,
          member.id,
          decision.cycle.id,
          decision.type,
          dateStr,
          waStatus,
          waBody,
          member.phone ?? null,
          waErr,
          decision.daysLate ?? null,
          decision.balance,
          new Date().toISOString(),
        ]
      );

      if (emailRes.changes > 0 || waRes.changes > 0) {
        plannedCount += 1;
      }
    }

    // Step 6: Cancel stale rows and expire WhatsApp older than 3 days
    const staleRows = await db.query<{ id: string; member_id: string; cycle_id: string | null; type: string }>(
      `SELECT id, member_id, cycle_id, type FROM messages
       WHERE type IN ('pre_due', 'due_today', 'overdue') AND status IN ('queued', 'pending')`
    );

    for (const row of staleRows) {
      const m = await db.queryOne<MemberRow>('SELECT * FROM members WHERE id = ?', [row.member_id]);
      if (!m || m.status !== 'active') {
        await db.run(`UPDATE messages SET status = 'cancelled', error = 'Member not active' WHERE id = ?`, [row.id]);
        continue;
      }
      if (row.type === 'overdue') {
        const overdueOpen = await db.queryOne<{ id: string }>(
          `SELECT id FROM fee_cycles WHERE member_id = ? AND status = 'open' AND due_date < ?`,
          [row.member_id, dateStr]
        );
        if (!overdueOpen) {
          await db.run(`UPDATE messages SET status = 'cancelled', error = 'Fee paid' WHERE id = ?`, [row.id]);
        }
      } else if (row.cycle_id) {
        const cy = await db.queryOne<{ status: string }>(`SELECT status FROM fee_cycles WHERE id = ?`, [row.cycle_id]);
        if (!cy || cy.status !== 'open') {
          await db.run(`UPDATE messages SET status = 'cancelled', error = 'Fee paid' WHERE id = ?`, [row.id]);
        }
      }
    }

    const expireBefore = addDays(dateStr, -APP_CONFIG.whatsappExpireDays);
    await db.run(
      `UPDATE messages SET status = 'expired', error = 'Older than 3 days'
       WHERE channel = 'whatsapp' AND status = 'pending' AND planned_for < ?`,
      [expireBefore]
    );

    // Step 7: Send queued emails
    const sendSummary = await sendQueuedEmails(APP_CONFIG.emailJobBudgetSeconds);
    const finalStatus: 'ok' | 'partial' =
      sendSummary.remainingQueued > 0 || sendSummary.failed > 0 ? 'partial' : 'ok';

    // Step 8: Update job_runs
    await db.run(
      `UPDATE job_runs
       SET status = ?, finished_at = ?, planned = ?, sent = ?, failed = ?, details = ?
       WHERE job = 'daily' AND run_date = ?`,
      [
        finalStatus,
        new Date().toISOString(),
        plannedCount,
        sendSummary.sent,
        sendSummary.failed,
        JSON.stringify({
          trigger,
          timeTravelActive,
          remainingQueued: sendSummary.remainingQueued,
          stoppedReason: sendSummary.stoppedReason,
        }),
        dateStr,
      ]
    );

    return {
      skipped: false,
      planned: plannedCount,
      sent: sendSummary.sent,
      failed: sendSummary.failed,
      remainingQueued: sendSummary.remainingQueued,
      status: finalStatus,
    };
  } catch (err) {
    await db.run(
      `UPDATE job_runs SET status = 'failed', finished_at = ?, details = ? WHERE job = 'daily' AND run_date = ?`,
      [new Date().toISOString(), JSON.stringify({ error: err instanceof Error ? err.message : String(err) }), dateStr]
    );
    throw err;
  }
}

export async function queuePaidConfirmation(
  result: RecordPaymentResult,
  executor?: DbExecutor
): Promise<{ emailMessageId: string; whatsappMessageId: string; emailStatus: string }> {
  const exec = executor ?? db;
  const settings = await getAllSettings(exec);
  const dateStr = today();
  const tpl = settings.templates.paid_confirmation;
  const firstName = result.member.full_name.trim().split(/\s+/)[0] || result.member.full_name;
  const isPartialOpen = result.isPartial || result.remainingBalance > 0;

  const vars: TemplateVariables = {
    first_name: firstName,
    full_name: result.member.full_name,
    amount: result.payment.amount.toLocaleString('en-US'),
    balance: result.remainingBalance.toLocaleString('en-US'),
    due_date: result.nextDueDate ? formatShortDate(result.nextDueDate) : '',
    next_due_date: result.nextDueDate ? formatShortDate(result.nextDueDate) : '',
    gym_name: settings.gym_name,
    gym_phone: settings.gym_phone || '',
    manager_name: result.payment.recorded_by,
    period: result.periodLabel || formatMonthName(result.payment.paid_on),
  };

  let emailBody = renderTemplateText(tpl.emailBody, vars);
  let waBody = renderTemplateText(tpl.whatsappBody, vars);

  if (isPartialOpen && result.remainingBalance > 0) {
    const partialLine = `A balance of ${formatRs(result.remainingBalance)} is still open.`;
    emailBody = `${emailBody}\n${partialLine}`;
    waBody = `${waBody} ${partialLine}`;
  }

  const emailSubject = renderTemplateText(tpl.emailSubject, vars);
  const emailHtml = renderEmailHtml({
    gymName: settings.gym_name,
    gymAddress: settings.gym_address,
    bodyText: emailBody,
  });

  const emailMessageId = crypto.randomUUID();
  const whatsappMessageId = crypto.randomUUID();
  const hasEmail = Boolean(result.member.email && result.member.email.includes('@'));
  const emailInitialStatus = !settings.email_enabled
    ? 'skipped'
    : hasEmail
      ? 'queued'
      : 'skipped';
  const emailInitialErr = !settings.email_enabled
    ? 'Email sending disabled'
    : hasEmail
      ? null
      : 'No email address';

  await exec.run(
    `INSERT INTO messages (id, dedupe_key, member_id, cycle_id, payment_id, type, channel, planned_for, status, subject, body, html, to_address, error, attempts, amount, created_at)
     VALUES (?, ?, ?, ?, ?, 'paid_confirmation', 'email', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [
      emailMessageId,
      `${result.member.id}|paid_confirmation|email|${result.payment.id}`,
      result.member.id,
      result.allocatedCycles[0]?.cycleId ?? null,
      result.payment.id,
      dateStr,
      emailInitialStatus,
      emailSubject,
      emailBody,
      emailHtml,
      result.member.email ?? null,
      emailInitialErr,
      result.payment.amount,
      new Date().toISOString(),
    ]
  );

  const hasPhone = Boolean(result.member.phone);
  await exec.run(
    `INSERT INTO messages (id, dedupe_key, member_id, cycle_id, payment_id, type, channel, planned_for, status, subject, body, html, to_address, error, attempts, amount, created_at)
     VALUES (?, ?, ?, ?, ?, 'paid_confirmation', 'whatsapp', ?, ?, NULL, ?, NULL, ?, ?, 0, ?, ?)
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [
      whatsappMessageId,
      `${result.member.id}|paid_confirmation|whatsapp|${result.payment.id}`,
      result.member.id,
      result.allocatedCycles[0]?.cycleId ?? null,
      result.payment.id,
      dateStr,
      hasPhone ? 'pending' : 'skipped',
      waBody,
      result.member.phone ?? null,
      hasPhone ? null : 'No phone number',
      result.payment.amount,
      new Date().toISOString(),
    ]
  );

  return {
    emailMessageId,
    whatsappMessageId,
    emailStatus: emailInitialStatus,
  };
}

export async function dispatchImmediateConfirmationEmail(emailMessageId: string, initialStatus: string): Promise<'sent' | 'queued' | 'skipped' | 'failed'> {
  if (initialStatus !== 'queued') return initialStatus as 'skipped';
  const res = await sendMessageRowNow(emailMessageId);
  return res.ok ? 'sent' : 'failed';
}

export async function createManualMessage(params: {
  memberId: string;
  channel: 'email' | 'whatsapp';
  text: string;
  subject?: string;
  delayMinutes?: number;
  userId: string;
  userName: string;
}): Promise<{ id: string; status: string; scheduledAt?: string; error?: string }> {
  const member = await db.queryOne<MemberRow>('SELECT * FROM members WHERE id = ?', [params.memberId]);
  if (!member) throw new Error('Member not found.');

  const settings = await getAllSettings();
  const dateStr = today();
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  if (params.channel === 'email') {
    if (!member.email) throw new Error('This member has no email address.');
    const subject = params.subject?.trim() || `Message from ${settings.gym_name}`;
    const html = renderEmailHtml({
      gymName: settings.gym_name,
      gymAddress: settings.gym_address,
      bodyText: params.text,
    });
    const delay = params.delayMinutes && params.delayMinutes > 0 ? Math.min(1440, Math.round(params.delayMinutes)) : 0;
    const scheduledAt = delay > 0 ? new Date(Date.now() + delay * 60_000).toISOString() : null;

    await db.run(
      `INSERT INTO messages (id, dedupe_key, member_id, type, channel, planned_for, status, subject, body, html, to_address, attempts, scheduled_at, created_at)
       VALUES (?, ?, ?, 'manual', 'email', ?, 'queued', ?, ?, ?, ?, 0, ?, ?)`,
      [id, `${member.id}|manual|email|${id}`, member.id, dateStr, subject, params.text, html, member.email, scheduledAt, nowIso]
    );

    if (scheduledAt) {
      await logActivity({
        userId: params.userId,
        userName: params.userName,
        action: 'manual_email_scheduled',
        entityType: 'member',
        entityId: member.id,
        summary: `${params.userName} scheduled an email to ${member.full_name} in ${delay} min.`,
      });
      return { id, status: 'queued', scheduledAt };
    }

    const sendRes = await sendMessageRowNow(id);
    await logActivity({
      userId: params.userId,
      userName: params.userName,
      action: 'manual_email_sent',
      entityType: 'member',
      entityId: member.id,
      summary: `${params.userName} sent a manual email to ${member.full_name}.`,
    });
    return { id, status: sendRes.ok ? 'sent' : 'failed', error: sendRes.error };
  }

  if (!member.phone) throw new Error('This member has no phone number.');
  await db.run(
    `INSERT INTO messages (id, dedupe_key, member_id, type, channel, planned_for, status, body, to_address, attempts, sent_at, sent_by, created_at)
     VALUES (?, ?, ?, 'manual', 'whatsapp', ?, 'sent', ?, ?, 1, ?, ?, ?)`,
    [id, `${member.id}|manual|whatsapp|${id}`, member.id, dateStr, params.text, member.phone, nowIso, params.userName, nowIso]
  );
  await logActivity({
    userId: params.userId,
    userName: params.userName,
    action: 'manual_whatsapp_sent',
    entityType: 'member',
    entityId: member.id,
    summary: `${params.userName} sent a WhatsApp reminder to ${member.full_name}.`,
  });
  return { id, status: 'sent' };
}
