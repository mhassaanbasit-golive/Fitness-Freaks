import crypto from 'node:crypto';
import { APP_CONFIG } from '../config.ts';
import { db, type DbExecutor } from './adapter.ts';
import { hashPassword } from '../services/crypto.ts';
import { addDays, addMonthsClamped, formatMonthName, formatShortDate } from '../services/dates.ts';
import { ensureDefaultSettings, getAllSettings, setSetting } from '../services/settings.ts';
import { renderEmailHtml, renderTemplateText, selectOverdueTemplateKey } from '../services/templates.ts';

const METHODS = ['cash', 'easypaisa', 'jazzcash', 'cash', 'bank'] as const;

export async function seedDatabase(forceReseed = false): Promise<void> {
  await ensureDefaultSettings();

  const seededRow = await db.queryOne<{ value: string }>(`SELECT value FROM settings WHERE key = 'seeded'`);
  const alreadySeeded = seededRow ? JSON.parse(seededRow.value) === true : false;
  if (alreadySeeded && !forceReseed) {
    return;
  }

  await db.tx(async (tx) => {
    const existingUsers = await tx.query<{ id: string }>('SELECT id FROM users');
    if (existingUsers.length === 0 || forceReseed) {
      if (forceReseed) {
        await tx.run('DELETE FROM attendance_logs');
        await tx.run('DELETE FROM login_attempts');
        await tx.run('DELETE FROM job_runs');
        await tx.run('DELETE FROM activity_log');
        await tx.run('DELETE FROM reports');
        await tx.run('DELETE FROM daily_close_items');
        await tx.run('DELETE FROM daily_closes');
        await tx.run('DELETE FROM messages');
        await tx.run('DELETE FROM payment_allocations');
        await tx.run('DELETE FROM payments');
        await tx.run('DELETE FROM fee_cycles');
        await tx.run('DELETE FROM members');
        await tx.run('DELETE FROM users');
      }

      const ownerInitPass = process.env.OWNER_INITIAL_PASSWORD?.trim();
      const managerInitPass = process.env.MANAGER_INITIAL_PASSWORD?.trim();
      const nowIso = new Date().toISOString();

      await tx.run(
        `INSERT INTO users (id, username, full_name, role, email, password_hash, must_change_password, token_version, tour_done, active, created_at)
         VALUES (?, 'mohsin', 'Mohsin Zulfiqar', 'owner', ?, ?, ?, 1, 0, 1, ?)`,
        [
          crypto.randomUUID(),
          APP_CONFIG.ownerDefaultEmail,
          ownerInitPass ? hashPassword(ownerInitPass) : null,
          ownerInitPass ? 1 : 0,
          nowIso,
        ]
      );

      await tx.run(
        `INSERT INTO users (id, username, full_name, role, email, password_hash, must_change_password, token_version, tour_done, active, created_at)
         VALUES (?, 'haroon', 'Haroon', 'manager', NULL, ?, ?, 1, 0, 1, ?)`,
        [
          crypto.randomUUID(),
          managerInitPass ? hashPassword(managerInitPass) : null,
          managerInitPass ? 1 : 0,
          nowIso,
        ]
      );
    }

    const existingMembers = await tx.query<{ id: string }>('SELECT id FROM members');
    if (existingMembers.length === 0) {
      await seedTestMembers(tx);
    }

    await setSetting('seeded', true, 'system', tx);
  });
}

export async function seedTestMembers(tx: DbExecutor): Promise<void> {
  const settings = await getAllSettings(tx);
  const seedBaseToday = '2026-12-02';
  const nowIso = new Date().toISOString();

  const specs = [
    {
      code: 'FF-0001',
      name: 'Muhammad Kashan',
      joinDate: '2026-01-10',
      anchorDay: 10,
      paidCutoff: '2026-10-10', // Jan 10..Oct 10 paid (10 cycles); Nov 10 unpaid; Dec 10 open future
    },
    {
      code: 'FF-0002',
      name: 'Muneeb Abbas',
      joinDate: '2026-01-20',
      anchorDay: 20,
      paidCutoff: '2026-11-20', // Jan 20..Nov 20 paid (11 cycles); Dec 20 open future
    },
    {
      code: 'FF-0003',
      name: 'Muhammad Hassaan Basit',
      joinDate: '2026-09-08',
      anchorDay: 8,
      paidCutoff: '2026-11-08', // Sep 8, Oct 8, Nov 8 paid; Dec 8 open future
    },
    {
      code: 'FF-0004',
      name: 'Adil Hussain',
      joinDate: '2026-10-02',
      anchorDay: 2,
      paidCutoff: '2026-11-02', // Oct 2, Nov 2 paid; Dec 2 due today unpaid
    },
  ];

  let paymentCounter = 0;

  for (const spec of specs) {
    const memberId = crypto.randomUUID();
    await tx.run(
      `INSERT INTO members (id, member_code, full_name, phone, email, photo_data, join_date, anchor_day, status, monthly_fee, discount, notes, is_test, messages_enabled, messages_start_date, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'active', 5000, 0, NULL, 1, 1, NULL, 'System', ?, ?)`,
      [
        memberId,
        spec.code,
        spec.name,
        APP_CONFIG.testMemberPhone,
        APP_CONFIG.testMemberEmail,
        spec.joinDate,
        spec.anchorDay,
        nowIso,
        nowIso,
      ]
    );

    // Generate monthly cycles from joinDate through first cycle > 2026-12-02
    const cycles: Array<{ id: string; dueDate: string; paid: boolean }> = [];
    let currentDue = spec.joinDate;
    while (true) {
      const cycleId = crypto.randomUUID();
      const isPaid = currentDue <= spec.paidCutoff;
      await tx.run(
        `INSERT INTO fee_cycles (id, member_id, due_date, amount_due, amount_paid, status, paid_on, created_at)
         VALUES (?, ?, ?, 5000, ?, ?, ?, ?)`,
        [cycleId, memberId, currentDue, isPaid ? 5000 : 0, isPaid ? 'paid' : 'open', isPaid ? currentDue : null, nowIso]
      );
      cycles.push({ id: cycleId, dueDate: currentDue, paid: isPaid });

      if (currentDue > seedBaseToday) break;
      currentDue = addMonthsClamped(currentDue, 1, spec.anchorDay);
    }

    let lastPaidCycle: { id: string; dueDate: string } | null = null;
    for (const c of cycles) {
      if (!c.paid) continue;
      paymentCounter += 1;
      const method = METHODS[(paymentCounter - 1) % METHODS.length];
      const recordedBy = paymentCounter % 4 === 0 ? 'Mohsin Zulfiqar' : 'Haroon';
      const paymentId = crypto.randomUUID();

      await tx.run(
        `INSERT INTO payments (id, member_id, amount, method, paid_on, note, recorded_by, recorded_at, is_historical, voided)
         VALUES (?, ?, 5000, ?, ?, NULL, ?, ?, 0, 0)`,
        [paymentId, memberId, method, c.dueDate, recordedBy, `${c.dueDate}T10:00:00.000Z`]
      );
      await tx.run(
        `INSERT INTO payment_allocations (id, payment_id, cycle_id, amount) VALUES (?, ?, ?, 5000)`,
        [crypto.randomUUID(), paymentId, c.id]
      );
      lastPaidCycle = c;
    }

    const firstName = spec.name.split(' ')[0];

    // Message history
    if (spec.code === 'FF-0001') {
      // Kashan: pre_due on 8 Nov (email and WhatsApp)
      const novCycle = cycles.find((c) => c.dueDate === '2026-11-10');
      if (novCycle) {
        const preTpl = settings.templates.pre_due;
        const vars = {
          first_name: firstName,
          full_name: spec.name,
          amount: '5,000',
          balance: '5,000',
          due_date: formatShortDate('2026-11-10'),
          gym_name: settings.gym_name,
          gym_phone: '',
        };
        const emailBody = renderTemplateText(preTpl.emailBody, vars);
        const waBody = renderTemplateText(preTpl.whatsappBody, vars);
        const emailSubj = renderTemplateText(preTpl.emailSubject, vars);
        const emailHtml = renderEmailHtml({
          gymName: settings.gym_name,
          gymAddress: settings.gym_address,
          bodyText: emailBody,
        });

        await tx.run(
          `INSERT INTO messages (id, dedupe_key, member_id, cycle_id, type, channel, planned_for, status, subject, body, html, to_address, attempts, amount, sent_at, sent_by, created_at)
           VALUES (?, ?, ?, ?, 'pre_due', 'email', '2026-11-08', 'sent', ?, ?, ?, ?, 1, 5000, '2026-11-08T04:05:00.000Z', 'system', '2026-11-08T04:00:00.000Z')`,
          [crypto.randomUUID(), `${memberId}|pre_due|email|2026-11-08|${novCycle.id}`, memberId, novCycle.id, emailSubj, emailBody, emailHtml, APP_CONFIG.testMemberEmail]
        );
        await tx.run(
          `INSERT INTO messages (id, dedupe_key, member_id, cycle_id, type, channel, planned_for, status, subject, body, html, to_address, attempts, amount, sent_at, sent_by, created_at)
           VALUES (?, ?, ?, ?, 'pre_due', 'whatsapp', '2026-11-08', 'sent', NULL, ?, NULL, ?, 1, 5000, '2026-11-08T05:00:00.000Z', 'haroon', '2026-11-08T04:00:00.000Z')`,
          [crypto.randomUUID(), `${memberId}|pre_due|whatsapp|2026-11-08|${novCycle.id}`, memberId, novCycle.id, waBody, APP_CONFIG.testMemberPhone]
        );

        // Overdue messages every day from 12 Nov to 1 Dec (20 days, days_late 2 to 21)
        for (let dayOffset = 0; dayOffset < 20; dayOffset++) {
          const msgDate = addDays('2026-11-12', dayOffset);
          const daysLate = dayOffset + 2;
          const tplKey = selectOverdueTemplateKey(daysLate);
          const ovTpl = settings.templates[tplKey];
          const ovVars = {
            first_name: firstName,
            full_name: spec.name,
            amount: '5,000',
            balance: '5,000',
            due_date: formatShortDate('2026-11-10'),
            days_late: daysLate,
            gym_name: settings.gym_name,
            gym_phone: '',
          };
          const ovEmailBody = renderTemplateText(ovTpl.emailBody, ovVars);
          const ovWaBody = renderTemplateText(ovTpl.whatsappBody, ovVars);
          const ovSubj = renderTemplateText(ovTpl.emailSubject, ovVars);
          const ovHtml = renderEmailHtml({
            gymName: settings.gym_name,
            gymAddress: settings.gym_address,
            bodyText: ovEmailBody,
          });

          await tx.run(
            `INSERT INTO messages (id, dedupe_key, member_id, cycle_id, type, channel, planned_for, status, subject, body, html, to_address, attempts, days_late, amount, sent_at, sent_by, created_at)
             VALUES (?, ?, ?, ?, 'overdue', 'email', ?, 'sent', ?, ?, ?, ?, 1, ?, 5000, ?, 'system', ?)`,
            [
              crypto.randomUUID(),
              `${memberId}|overdue|email|${msgDate}|${novCycle.id}`,
              memberId,
              novCycle.id,
              msgDate,
              ovSubj,
              ovEmailBody,
              ovHtml,
              APP_CONFIG.testMemberEmail,
              daysLate,
              `${msgDate}T04:05:00.000Z`,
              `${msgDate}T04:00:00.000Z`,
            ]
          );
          await tx.run(
            `INSERT INTO messages (id, dedupe_key, member_id, cycle_id, type, channel, planned_for, status, subject, body, html, to_address, attempts, days_late, amount, sent_at, sent_by, created_at)
             VALUES (?, ?, ?, ?, 'overdue', 'whatsapp', ?, 'sent', NULL, ?, NULL, ?, 1, ?, 5000, ?, 'haroon', ?)`,
            [
              crypto.randomUUID(),
              `${memberId}|overdue|whatsapp|${msgDate}|${novCycle.id}`,
              memberId,
              novCycle.id,
              msgDate,
              ovWaBody,
              APP_CONFIG.testMemberPhone,
              daysLate,
              `${msgDate}T05:00:00.000Z`,
              `${msgDate}T04:00:00.000Z`,
            ]
          );
        }
      }
    } else if (lastPaidCycle) {
      // Muneeb, Hassaan, Adil: one paid_confirmation on date of last payment
      const paidTpl = settings.templates.paid_confirmation;
      const nextDue = addMonthsClamped(lastPaidCycle.dueDate, 1, spec.anchorDay);
      const vars = {
        first_name: firstName,
        full_name: spec.name,
        amount: '5,000',
        balance: '0',
        due_date: formatShortDate(nextDue),
        next_due_date: formatShortDate(nextDue),
        period: formatMonthName(lastPaidCycle.dueDate),
        gym_name: settings.gym_name,
        gym_phone: '',
      };
      const emailBody = renderTemplateText(paidTpl.emailBody, vars);
      const waBody = renderTemplateText(paidTpl.whatsappBody, vars);
      const emailSubj = renderTemplateText(paidTpl.emailSubject, vars);
      const emailHtml = renderEmailHtml({
        gymName: settings.gym_name,
        gymAddress: settings.gym_address,
        bodyText: emailBody,
      });

      await tx.run(
        `INSERT INTO messages (id, dedupe_key, member_id, cycle_id, type, channel, planned_for, status, subject, body, html, to_address, attempts, amount, sent_at, sent_by, created_at)
         VALUES (?, ?, ?, ?, 'paid_confirmation', 'email', ?, 'sent', ?, ?, ?, ?, 1, 5000, ?, 'system', ?)`,
        [
          crypto.randomUUID(),
          `${memberId}|paid_confirmation|email|seed-${lastPaidCycle.id}`,
          memberId,
          lastPaidCycle.id,
          lastPaidCycle.dueDate,
          emailSubj,
          emailBody,
          emailHtml,
          APP_CONFIG.testMemberEmail,
          `${lastPaidCycle.dueDate}T10:02:00.000Z`,
          `${lastPaidCycle.dueDate}T10:00:00.000Z`,
        ]
      );
      await tx.run(
        `INSERT INTO messages (id, dedupe_key, member_id, cycle_id, type, channel, planned_for, status, subject, body, html, to_address, attempts, amount, sent_at, sent_by, created_at)
         VALUES (?, ?, ?, ?, 'paid_confirmation', 'whatsapp', ?, 'sent', NULL, ?, NULL, ?, 1, 5000, ?, 'haroon', ?)`,
        [
          crypto.randomUUID(),
          `${memberId}|paid_confirmation|whatsapp|seed-${lastPaidCycle.id}`,
          memberId,
          lastPaidCycle.id,
          lastPaidCycle.dueDate,
          waBody,
          APP_CONFIG.testMemberPhone,
          `${lastPaidCycle.dueDate}T10:05:00.000Z`,
          `${lastPaidCycle.dueDate}T10:00:00.000Z`,
        ]
      );
    }

    await tx.run(
      `INSERT INTO activity_log (id, user_id, user_name, action, entity_type, entity_id, summary, created_at)
       VALUES (?, NULL, 'System', 'seed_history', 'member', ?, ?, ?)`,
      [crypto.randomUUID(), memberId, `Seeded history for ${spec.name} (${spec.code}).`, nowIso]
    );
  }
}
