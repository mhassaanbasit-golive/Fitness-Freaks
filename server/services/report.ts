import crypto from 'node:crypto';
import { db } from '../db/adapter.ts';
import { logActivity } from './audit.ts';
import {
  addDays,
  addMonthsClamped,
  diffDays,
  formatHuman,
  formatMonthName,
  formatShortDate,
  mostRecentSunday,
  pkDateOfTimestamp,
  pkTimeHHMM,
  startOfWeek,
  today,
  yearMonthOf,
} from './dates.ts';
import {
  formatRs,
  getMemberEnrichedList,
  type FeeCycleRow,
  type MemberRow,
  type PaymentRow,
} from './fees.ts';
import { sendSingleEmail } from './mailer.ts';
import { getAllSettings } from './settings.ts';
import { escapeHtml } from './templates.ts';

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[,"\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvCell).join(','));
  }
  return lines.join('\n');
}

export interface WeeklyReportSummary {
  periodFrom: string;
  periodTo: string;
  prevPeriodFrom: string;
  prevPeriodTo: string;
  collectedThisWeek: number;
  collectedPrevWeek: number;
  membersWhoPaid: number;
  activeMembersCount: number;
  membersOverdueCount: number;
  totalOwedNow: number;
  byMethod: Record<string, number>;
  payments: Array<{
    id: string;
    paidOn: string;
    memberName: string;
    memberCode: string;
    amount: number;
    method: string;
    recordedBy: string;
  }>;
  voidedPayments: Array<{
    id: string;
    paidOn: string;
    memberName: string;
    amount: number;
    voidReason: string;
    voidedBy: string;
  }>;
  overdueList: Array<{
    memberId: string;
    memberCode: string;
    memberName: string;
    daysLate: number;
    balance: number;
    remindersSent: number;
    lastReminderDate: string | null;
    promiseUntil: string | null;
  }>;
  dueNextWeek: Array<{
    memberId: string;
    memberName: string;
    dueDate: string;
    amount: number;
  }>;
  messagesSummary: {
    emailsSent: number;
    emailsFailed: number;
    whatsappSent: number;
    whatsappSkippedOrExpired: number;
    byType: Record<string, { emailSent: number; whatsappSent: number }>;
  };
  dailyCloses: Array<{
    date: string;
    closed: boolean;
    closedBy: string | null;
    closedAt: string | null;
  }>;
  teamActivity: Array<{
    userName: string;
    paymentsRecorded: number;
    voids: number;
    edits: number;
  }>;
}

function renderWeeklyReportHtml(summary: WeeklyReportSummary, gymName: string): string {
  const headerRange = `${formatShortDate(summary.periodFrom)} to ${formatHuman(summary.periodTo)}`;
  const diff = summary.collectedThisWeek - summary.collectedPrevWeek;
  const diffLabel =
    diff === 0
      ? 'Same as previous week'
      : `${diff > 0 ? '+' : '-'}${Math.abs(diff).toLocaleString('en-US')} PKR vs previous week`;

  const paymentsRows =
    summary.payments.length === 0
      ? `<tr><td colspan="5" style="padding:12px;color:#A8A8A2;">No payments recorded this week.</td></tr>`
      : summary.payments
          .map(
            (p) => `<tr>
              <td style="padding:10px 8px;border-bottom:1px solid #242424;color:#F4F4F0;">${escapeHtml(formatShortDate(p.paidOn))}</td>
              <td style="padding:10px 8px;border-bottom:1px solid #242424;color:#F4F4F0;">${escapeHtml(p.memberName)}</td>
              <td style="padding:10px 8px;border-bottom:1px solid #242424;color:#E6FF3F;text-align:right;font-weight:600;">${p.amount.toLocaleString('en-US')} PKR</td>
              <td style="padding:10px 8px;border-bottom:1px solid #242424;color:#A8A8A2;">${escapeHtml(p.method)}</td>
              <td style="padding:10px 8px;border-bottom:1px solid #242424;color:#A8A8A2;">${escapeHtml(p.recordedBy)}</td>
            </tr>`
          )
          .join('');

  const overdueRows =
    summary.overdueList.length === 0
      ? `<tr><td colspan="5" style="padding:12px;color:#A8A8A2;">No overdue members.</td></tr>`
      : summary.overdueList
          .map(
            (o) => `<tr>
              <td style="padding:10px 8px;border-bottom:1px solid #242424;color:#F4F4F0;">${escapeHtml(o.memberName)}</td>
              <td style="padding:10px 8px;border-bottom:1px solid #242424;color:#FF3B1F;font-weight:600;">${o.daysLate} days</td>
              <td style="padding:10px 8px;border-bottom:1px solid #242424;color:#F4F4F0;text-align:right;">${o.balance.toLocaleString('en-US')} PKR</td>
              <td style="padding:10px 8px;border-bottom:1px solid #242424;color:#A8A8A2;">${o.remindersSent} (${o.lastReminderDate ? escapeHtml(formatShortDate(o.lastReminderDate)) : 'none'})</td>
              <td style="padding:10px 8px;border-bottom:1px solid #242424;color:#A8A8A2;">${o.promiseUntil ? escapeHtml(formatShortDate(o.promiseUntil)) : '-'}</td>
            </tr>`
          )
          .join('');

  const closeRows = summary.dailyCloses
    .map(
      (c) =>
        `<tr><td style="padding:8px;border-bottom:1px solid #242424;color:#F4F4F0;">${escapeHtml(formatShortDate(c.date))}</td><td style="padding:8px;border-bottom:1px solid #242424;color:${c.closed ? '#E6FF3F' : '#FF5A1F'};">${c.closed ? `Closed by ${escapeHtml(c.closedBy ?? '')}` : 'Not closed'}</td></tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:24px 12px;background:#050505;color:#F4F4F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:680px;margin:0 auto;background:#121212;border:1px solid #242424;border-radius:20px;overflow:hidden;">
    <tr><td style="height:4px;background:linear-gradient(90deg,#FF8A1F,#FF5A1F,#E6FF3F);"></td></tr>
    <tr>
      <td style="padding:28px 28px 16px 28px;">
        <div style="font-size:14px;color:#A8A8A2;margin-bottom:6px;">${escapeHtml(gymName)}</div>
        <h1 style="margin:0 0 18px 0;font-size:24px;color:#F4F4F0;">Weekly report, ${escapeHtml(headerRange)}</h1>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="8">
          <tr>
            <td style="background:#1A1A1A;border:1px solid #242424;border-radius:14px;padding:16px;width:50%;">
              <div style="color:#A8A8A2;font-size:13px;">Collected this week</div>
              <div style="color:#E6FF3F;font-size:28px;font-weight:700;margin-top:4px;">${summary.collectedThisWeek.toLocaleString('en-US')} PKR</div>
              <div style="color:#A8A8A2;font-size:12px;margin-top:4px;">${escapeHtml(diffLabel)}</div>
            </td>
            <td style="background:#1A1A1A;border:1px solid #242424;border-radius:14px;padding:16px;width:50%;">
              <div style="color:#A8A8A2;font-size:13px;">Total owed now</div>
              <div style="color:#FF5A1F;font-size:28px;font-weight:700;margin-top:4px;">${summary.totalOwedNow.toLocaleString('en-US')} PKR</div>
              <div style="color:#A8A8A2;font-size:12px;margin-top:4px;">${summary.membersOverdueCount} unpaid overdue, ${summary.membersWhoPaid} paid</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:12px 28px;">
        <h2 style="font-size:16px;color:#F4F4F0;margin:12px 0 8px 0;">Payments</h2>
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;">
          <thead><tr><th align="left" style="padding:8px;color:#A8A8A2;border-bottom:1px solid #242424;">Date</th><th align="left" style="padding:8px;color:#A8A8A2;border-bottom:1px solid #242424;">Member</th><th align="right" style="padding:8px;color:#A8A8A2;border-bottom:1px solid #242424;">Amount</th><th align="left" style="padding:8px;color:#A8A8A2;border-bottom:1px solid #242424;">Method</th><th align="left" style="padding:8px;color:#A8A8A2;border-bottom:1px solid #242424;">By</th></tr></thead>
          <tbody>${paymentsRows}</tbody>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:12px 28px;">
        <h2 style="font-size:16px;color:#F4F4F0;margin:12px 0 8px 0;">Who has not paid</h2>
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;">
          <thead><tr><th align="left" style="padding:8px;color:#A8A8A2;border-bottom:1px solid #242424;">Member</th><th align="left" style="padding:8px;color:#A8A8A2;border-bottom:1px solid #242424;">Late</th><th align="right" style="padding:8px;color:#A8A8A2;border-bottom:1px solid #242424;">Balance</th><th align="left" style="padding:8px;color:#A8A8A2;border-bottom:1px solid #242424;">Reminders</th><th align="left" style="padding:8px;color:#A8A8A2;border-bottom:1px solid #242424;">Promise</th></tr></thead>
          <tbody>${overdueRows}</tbody>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:12px 28px 28px 28px;">
        <h2 style="font-size:16px;color:#F4F4F0;margin:12px 0 8px 0;">Daily Close</h2>
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;">
          <tbody>${closeRows}</tbody>
        </table>
        <p style="margin:18px 0 0 0;color:#A8A8A2;font-size:13px;">Messages this week: ${summary.messagesSummary.emailsSent} emails sent, ${summary.messagesSummary.emailsFailed} failed, ${summary.messagesSummary.whatsappSent} WhatsApp sent, ${summary.messagesSummary.whatsappSkippedOrExpired} skipped/expired.</p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function generateWeeklyReport(params: {
  periodTo?: string;
  trigger?: 'cron' | 'catchup' | 'manual' | 'scheduler';
  force?: boolean;
  userId?: string;
  userName?: string;
}): Promise<{ reportId: string; status: 'sent' | 'failed'; alreadyExisted: boolean }> {
  const settings = await getAllSettings();
  const refDate = params.periodTo || mostRecentSunday(today());
  const periodTo = refDate;
  const periodFrom = startOfWeek(periodTo);
  const prevPeriodFrom = addDays(periodFrom, -7);
  const prevPeriodTo = addDays(periodTo, -7);

  const existing = await db.queryOne<{ id: string; status: string }>(
    `SELECT id, status FROM reports WHERE kind = 'weekly' AND period_to = ?`,
    [periodTo]
  );

  if (existing && existing.status === 'sent' && !params.force) {
    return { reportId: existing.id, status: 'sent', alreadyExisted: true };
  }

  const enriched = await getMemberEnrichedList(periodTo);
  const memberNameById = new Map(enriched.map((m) => [m.id, { name: m.full_name, code: m.member_code }]));

  const allPayments = await db.query<PaymentRow>(
    `SELECT * FROM payments WHERE is_historical = 0 AND paid_on >= ? AND paid_on <= ? ORDER BY paid_on ASC, recorded_at ASC`,
    [prevPeriodFrom, periodTo]
  );

  const weekPayments = allPayments.filter((p) => p.paid_on >= periodFrom && p.paid_on <= periodTo && p.voided === 0);
  const prevWeekPayments = allPayments.filter((p) => p.paid_on >= prevPeriodFrom && p.paid_on <= prevPeriodTo && p.voided === 0);
  const voidedThisWeek = allPayments.filter((p) => p.paid_on >= periodFrom && p.paid_on <= periodTo && p.voided === 1);

  const collectedThisWeek = weekPayments.reduce((s, p) => s + Number(p.amount), 0);
  const collectedPrevWeek = prevWeekPayments.reduce((s, p) => s + Number(p.amount), 0);
  const membersWhoPaid = new Set(weekPayments.map((p) => p.member_id)).size;
  const activeMembersCount = enriched.filter((m) => m.status === 'active').length;
  const byMethod: Record<string, number> = { cash: 0, easypaisa: 0, jazzcash: 0, bank: 0, other: 0 };
  for (const p of weekPayments) {
    const k = p.method in byMethod ? p.method : 'other';
    byMethod[k] += Number(p.amount);
  }

  const overdueMembers = enriched
    .filter((m) => m.derived.derivedStatus === 'overdue')
    .sort((a, b) => b.derived.daysLate - a.derived.daysLate);

  const overdueList = overdueMembers.map((m) => ({
    memberId: m.id,
    memberCode: m.member_code,
    memberName: m.full_name,
    daysLate: m.derived.daysLate,
    balance: m.derived.balance,
    remindersSent: m.msgStats.totalSent,
    lastReminderDate: m.msgStats.lastMessageDate,
    promiseUntil: m.promise_until,
  }));

  const totalOwedNow = enriched.reduce((s, m) => s + m.derived.balance, 0);

  const nextWeekEnd = addDays(periodTo, 7);
  const dueNextWeek = enriched
    .filter(
      (m) =>
        m.status === 'active' &&
        m.derived.nextDueDate &&
        m.derived.nextDueDate > periodTo &&
        m.derived.nextDueDate <= nextWeekEnd
    )
    .map((m) => ({
      memberId: m.id,
      memberName: m.full_name,
      dueDate: m.derived.nextDueDate!,
      amount: m.derived.nextDueAmount,
    }));

  const msgRows = await db.query<{ channel: string; status: string; type: string }>(
    `SELECT channel, status, type FROM messages WHERE planned_for >= ? AND planned_for <= ?`,
    [periodFrom, periodTo]
  );

  const byType: Record<string, { emailSent: number; whatsappSent: number }> = {};
  let emailsSent = 0;
  let emailsFailed = 0;
  let whatsappSent = 0;
  let whatsappSkippedOrExpired = 0;

  for (const r of msgRows) {
    if (!byType[r.type]) byType[r.type] = { emailSent: 0, whatsappSent: 0 };
    if (r.channel === 'email') {
      if (r.status === 'sent') {
        emailsSent += 1;
        byType[r.type].emailSent += 1;
      } else if (r.status === 'failed') {
        emailsFailed += 1;
      }
    } else if (r.channel === 'whatsapp') {
      if (r.status === 'sent') {
        whatsappSent += 1;
        byType[r.type].whatsappSent += 1;
      } else if (r.status === 'skipped' || r.status === 'expired') {
        whatsappSkippedOrExpired += 1;
      }
    }
  }

  const closes = await db.query<{ close_date: string; closed_by: string; closed_at: string }>(
    `SELECT close_date, closed_by, closed_at FROM daily_closes WHERE close_date >= ? AND close_date <= ?`,
    [periodFrom, periodTo]
  );
  const closeMap = new Map(closes.map((c) => [c.close_date, c]));
  const dailyCloses: WeeklyReportSummary['dailyCloses'] = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(periodFrom, i);
    const c = closeMap.get(d);
    dailyCloses.push({
      date: d,
      closed: Boolean(c),
      closedBy: c?.closed_by ?? null,
      closedAt: c?.closed_at ?? null,
    });
  }

  const activityRows = await db.query<{ user_name: string | null; action: string; created_at: string }>(
    `SELECT user_name, action, created_at FROM activity_log ORDER BY created_at DESC LIMIT 500`
  );
  const teamMap = new Map<string, { paymentsRecorded: number; voids: number; edits: number }>();
  for (const a of activityRows) {
    const d = pkDateOfTimestamp(a.created_at);
    if (d < periodFrom || d > periodTo) continue;
    const name = a.user_name || 'System';
    if (name === 'System') continue;
    const entry = teamMap.get(name) ?? { paymentsRecorded: 0, voids: 0, edits: 0 };
    if (a.action === 'payment_recorded') entry.paymentsRecorded += 1;
    else if (a.action === 'payment_voided') entry.voids += 1;
    else if (a.action.includes('edited') || a.action.includes('updated') || a.action.includes('created')) entry.edits += 1;
    teamMap.set(name, entry);
  }

  const summary: WeeklyReportSummary = {
    periodFrom,
    periodTo,
    prevPeriodFrom,
    prevPeriodTo,
    collectedThisWeek,
    collectedPrevWeek,
    membersWhoPaid,
    activeMembersCount,
    membersOverdueCount: overdueList.length,
    totalOwedNow,
    byMethod,
    payments: weekPayments.map((p) => ({
      id: p.id,
      paidOn: p.paid_on,
      memberName: memberNameById.get(p.member_id)?.name ?? 'Unknown',
      memberCode: memberNameById.get(p.member_id)?.code ?? '',
      amount: Number(p.amount),
      method: p.method,
      recordedBy: p.recorded_by,
    })),
    voidedPayments: voidedThisWeek.map((p) => ({
      id: p.id,
      paidOn: p.paid_on,
      memberName: memberNameById.get(p.member_id)?.name ?? 'Unknown',
      amount: Number(p.amount),
      voidReason: p.void_reason ?? '',
      voidedBy: p.voided_by ?? '',
    })),
    overdueList,
    dueNextWeek,
    messagesSummary: {
      emailsSent,
      emailsFailed,
      whatsappSent,
      whatsappSkippedOrExpired,
      byType,
    },
    dailyCloses,
    teamActivity: Array.from(teamMap.entries()).map(([userName, counts]) => ({ userName, ...counts })),
  };

  const paymentsCsv = buildCsv(
    ['Date', 'Code', 'Member', 'Amount (PKR)', 'Method', 'Recorded By', 'Note'],
    weekPayments.map((p) => [
      p.paid_on,
      memberNameById.get(p.member_id)?.code ?? '',
      memberNameById.get(p.member_id)?.name ?? '',
      p.amount,
      p.method,
      p.recorded_by,
      p.note ?? '',
    ])
  );

  const overdueCsv = buildCsv(
    ['Code', 'Member', 'Days Late', 'Balance (PKR)', 'Reminders Sent', 'Last Reminder', 'Promise Until'],
    overdueList.map((o) => [
      o.memberCode,
      o.memberName,
      o.daysLate,
      o.balance,
      o.remindersSent,
      o.lastReminderDate ?? '',
      o.promiseUntil ?? '',
    ])
  );

  const membersBackupCsv = buildCsv(
    ['Code', 'Name', 'Phone', 'Email', 'Join Date', 'Status', 'Monthly Fee', 'Discount'],
    enriched.map((m) => [m.member_code, m.full_name, m.phone ?? '', m.email ?? '', m.join_date, m.status, m.monthly_fee, m.discount])
  );

  const subject = `${settings.gym_name} weekly report: ${formatShortDate(periodFrom)} to ${formatHuman(periodTo)}`;
  const html = renderWeeklyReportHtml(summary, settings.gym_name);

  // Build recipients
  const recipients = new Set<string>(settings.owner_report_emails.filter((e) => e.includes('@')));
  if (settings.report_also_to_manager) {
    const manager = await db.queryOne<{ email: string | null }>(`SELECT email FROM users WHERE role = 'manager'`);
    if (manager?.email && manager.email.includes('@')) {
      recipients.add(manager.email);
    }
  }
  const toList = Array.from(recipients);

  const reportId = existing?.id ?? crypto.randomUUID();
  const csvBundle = JSON.stringify({ paymentsCsv, overdueCsv });
  const nowIso = new Date().toISOString();

  let status: 'sent' | 'failed' = 'failed';
  let sentAt: string | null = null;

  if (settings.weekly_report_enabled && toList.length > 0 && settings.email_enabled) {
    const plainSummary = `${settings.gym_name} weekly report (${formatShortDate(periodFrom)} to ${formatHuman(periodTo)})\nCollected: ${collectedThisWeek.toLocaleString('en-US')} PKR\nOverdue: ${overdueList.length} members (${totalOwedNow.toLocaleString('en-US')} PKR)`;
    const mailRes = await sendSingleEmail({
      to: toList.join(', '),
      subject,
      text: plainSummary,
      html,
      attachments: [
        { filename: `payments-${periodFrom}-to-${periodTo}.csv`, content: paymentsCsv },
        { filename: `overdue-${periodTo}.csv`, content: overdueCsv },
        { filename: `members-backup-${periodTo}.csv`, content: membersBackupCsv },
      ],
    });
    if (mailRes.ok) {
      status = 'sent';
      sentAt = new Date().toISOString();
    }
  }

  await db.run(
    `INSERT INTO reports (id, kind, period_from, period_to, status, sent_to, sent_at, subject, html, summary_json, csv, created_at)
     VALUES (?, 'weekly', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (kind, period_to) DO UPDATE SET
       status = excluded.status,
       sent_to = excluded.sent_to,
       sent_at = excluded.sent_at,
       subject = excluded.subject,
       html = excluded.html,
       summary_json = excluded.summary_json,
       csv = excluded.csv`,
    [
      reportId,
      periodFrom,
      periodTo,
      status,
      toList.join(', '),
      sentAt,
      subject,
      html,
      JSON.stringify(summary),
      csvBundle,
      nowIso,
    ]
  );

  await db.run(
    `INSERT INTO job_runs (id, job, run_date, started_at, finished_at, status, planned, sent, failed, details, trigger)
     VALUES (?, 'weekly', ?, ?, ?, ?, 1, ?, ?, ?, ?)
     ON CONFLICT (job, run_date) DO UPDATE SET
       finished_at = excluded.finished_at,
       status = excluded.status,
       sent = excluded.sent,
       failed = excluded.failed,
       details = excluded.details`,
    [
      crypto.randomUUID(),
      periodTo,
      nowIso,
      new Date().toISOString(),
      status === 'sent' ? 'ok' : 'failed',
      status === 'sent' ? 1 : 0,
      status === 'sent' ? 0 : 1,
      JSON.stringify({ periodFrom, periodTo, recipients: toList.length }),
      params.trigger ?? 'manual',
    ]
  );

  await logActivity({
    userId: params.userId ?? null,
    userName: params.userName ?? 'System',
    action: 'weekly_report_generated',
    entityType: 'report',
    entityId: reportId,
    summary: `${params.userName ?? 'System'} generated weekly report (${formatShortDate(periodFrom)} to ${formatHuman(periodTo)}): ${status}.`,
  });

  return { reportId, status, alreadyExisted: false };
}

export async function resendWeeklyReport(reportId: string, userId: string, userName: string): Promise<{ ok: boolean; error?: string }> {
  const report = await db.queryOne<{
    id: string;
    period_from: string;
    period_to: string;
    subject: string | null;
    html: string | null;
    csv: string | null;
    summary_json: string | null;
  }>(`SELECT * FROM reports WHERE id = ?`, [reportId]);

  if (!report) return { ok: false, error: 'Report not found.' };
  const settings = await getAllSettings();
  const recipients = new Set<string>(settings.owner_report_emails.filter((e) => e.includes('@')));
  if (settings.report_also_to_manager) {
    const manager = await db.queryOne<{ email: string | null }>(`SELECT email FROM users WHERE role = 'manager'`);
    if (manager?.email && manager.email.includes('@')) recipients.add(manager.email);
  }
  const toList = Array.from(recipients);
  if (toList.length === 0) return { ok: false, error: 'No owner report email is configured.' };

  let paymentsCsv = '';
  let overdueCsv = '';
  if (report.csv) {
    try {
      const parsed = JSON.parse(report.csv) as { paymentsCsv?: string; overdueCsv?: string };
      paymentsCsv = parsed.paymentsCsv ?? '';
      overdueCsv = parsed.overdueCsv ?? '';
    } catch {
      // ignore
    }
  }

  const mailRes = await sendSingleEmail({
    to: toList.join(', '),
    subject: report.subject || `Fitness Freaks weekly report`,
    text: `Weekly report for ${formatShortDate(report.period_from)} to ${formatHuman(report.period_to)}.`,
    html: report.html || '',
    attachments: [
      { filename: `payments-${report.period_from}-to-${report.period_to}.csv`, content: paymentsCsv },
      { filename: `overdue-${report.period_to}.csv`, content: overdueCsv },
    ],
  });

  if (mailRes.ok) {
    await db.run(
      `UPDATE reports SET status = 'sent', sent_to = ?, sent_at = ? WHERE id = ?`,
      [toList.join(', '), new Date().toISOString(), report.id]
    );
    await logActivity({
      userId,
      userName,
      action: 'weekly_report_resent',
      entityType: 'report',
      entityId: report.id,
      summary: `${userName} resent weekly report (${formatShortDate(report.period_from)} to ${formatHuman(report.period_to)}).`,
    });
    return { ok: true };
  }

  return { ok: false, error: mailRes.error || 'Could not send report email.' };
}

export async function getMonthlySummary(todayStr: string) {
  const [payments, cycles, messages] = await Promise.all([
    db.query<PaymentRow>(`SELECT * FROM payments WHERE voided = 0 AND is_historical = 0`),
    db.query<FeeCycleRow>(`SELECT * FROM fee_cycles WHERE status != 'void'`),
    db.query<{ planned_for: string; status: string }>(`SELECT planned_for, status FROM messages WHERE status = 'sent'`),
  ]);

  const rows: Array<{
    month: string;
    label: string;
    collected: number;
    membersPaid: number;
    avgDaysLate: number;
    overdueAtMonthEnd: number;
    messagesSent: number;
  }> = [];

  for (let i = 11; i >= 0; i--) {
    const firstOfMonth = addMonthsClamped(todayStr.slice(0, 7) + '-01', -i, 1);
    const ym = yearMonthOf(firstOfMonth);
    const monthEnd = addDays(addMonthsClamped(firstOfMonth, 1, 1), -1);
    const effectiveEnd = monthEnd > todayStr ? todayStr : monthEnd;

    const monthPayments = payments.filter((p) => p.paid_on.startsWith(ym));
    const collected = monthPayments.reduce((s, p) => s + Number(p.amount), 0);
    const membersPaid = new Set(monthPayments.map((p) => p.member_id)).size;

    // Average days late for cycles paid in this month after their due date
    const paidCyclesInMonth = cycles.filter(
      (c) => c.status === 'paid' && c.paid_on && c.paid_on.startsWith(ym) && c.paid_on > c.due_date
    );
    const avgDaysLate =
      paidCyclesInMonth.length > 0
        ? Math.round(
            paidCyclesInMonth.reduce((s, c) => s + diffDays(c.paid_on!, c.due_date), 0) / paidCyclesInMonth.length
          )
        : 0;

    // Overdue at month end
    const overdueMemberIds = new Set(
      cycles
        .filter((c) => c.due_date < effectiveEnd && (c.status === 'open' || (c.paid_on && c.paid_on > effectiveEnd)))
        .map((c) => c.member_id)
    );

    const messagesSent = messages.filter((m) => m.planned_for.startsWith(ym)).length;

    rows.push({
      month: ym,
      label: `${formatMonthName(firstOfMonth)} ${ym.slice(0, 4)}`,
      collected,
      membersPaid,
      avgDaysLate,
      overdueAtMonthEnd: overdueMemberIds.size,
      messagesSent,
    });
  }

  return rows;
}
