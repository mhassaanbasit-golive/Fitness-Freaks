import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/adapter.ts';
import { requireAuth } from '../middleware/auth.ts';
import { logActivity } from '../services/audit.ts';
import { addDays, formatHuman, formatShortDate, isValidYMD, today } from '../services/dates.ts';
import { getDashboardData, getMemberEnrichedList } from '../services/fees.ts';

export const closeRouter = Router();

closeRouter.get('/unclosed', requireAuth, async (_req, res) => {
  const dash = await getDashboardData(today());
  res.json({ ok: true, data: { unclosedDays: dash.unclosedDays, lastClosedDate: dash.lastClosedDate } });
});

closeRouter.get('/:date', requireAuth, async (req, res) => {
  const dateStr = String(req.params.date);
  if (!isValidYMD(dateStr)) {
    res.status(400).json({ ok: false, error: { code: 'INVALID_DATE', message: 'Invalid date.' } });
    return;
  }

  const enriched = await getMemberEnrichedList(today());
  const closeRow = await db.queryOne<{
    id: string;
    close_date: string;
    closed_by: string;
    closed_at: string;
    collected_amount: number;
    paid_count: number;
    unpaid_count: number;
    promised_count: number;
    note: string | null;
  }>(`SELECT * FROM daily_closes WHERE close_date = ?`, [dateStr]);

  const draftOrCommittedId = closeRow?.id ?? `draft:${dateStr}`;
  const savedItems = await db.query<{
    member_id: string;
    decision: 'paid' | 'unpaid' | 'promised';
    balance_snapshot: number | null;
    days_late_snapshot: number | null;
    promise_date: string | null;
    note: string | null;
  }>(`SELECT * FROM daily_close_items WHERE close_id = ?`, [draftOrCommittedId]);

  const savedByMember = new Map(savedItems.map((i) => [i.member_id, i]));

  const dayPayments = await db.query<{ member_id: string; amount: number; recorded_at: string }>(
    `SELECT member_id, amount, recorded_at FROM payments WHERE paid_on = ? AND voided = 0 AND is_historical = 0`,
    [dateStr]
  );
  const paidOnDateMap = new Map<string, number>();
  let postClosePaymentsCount = 0;
  for (const p of dayPayments) {
    paidOnDateMap.set(p.member_id, (paidOnDateMap.get(p.member_id) ?? 0) + Number(p.amount));
    if (closeRow && p.recorded_at > closeRow.closed_at) {
      postClosePaymentsCount += 1;
    }
  }
  const collectedOnDate = dayPayments.reduce((s, p) => s + Number(p.amount), 0);

  // Relevant members for Daily Close: due today OR overdue OR paid on that date
  const rows: Array<{
    member_id: string;
    member_code: string;
    full_name: string;
    has_photo: boolean;
    phone: string | null;
    derivedStatus: string;
    daysLate: number;
    balance: number;
    messagesSent: number;
    paidOnDateAmount: number;
    decision: 'paid' | 'unpaid' | 'promised' | null;
    promise_date: string | null;
    note: string | null;
  }> = [];

  for (const m of enriched) {
    const paidTodayAmt = paidOnDateMap.get(m.id) ?? 0;
    const isDueOrOverdueOnDate =
      m.status === 'active' &&
      m.cycles.some(
        (c) =>
          c.due_date <= dateStr &&
          (c.status === 'open' || (c.paid_on !== null && c.paid_on >= dateStr))
      );

    if (!isDueOrOverdueOnDate && paidTodayAmt === 0) continue;

    const saved = savedByMember.get(m.id);
    let decision: 'paid' | 'unpaid' | 'promised' | null = saved?.decision ?? null;
    if (!decision && paidTodayAmt > 0 && m.derived.balance === 0) {
      decision = 'paid';
    }
    if (!decision && !closeRow && m.promise_until && m.promise_until >= dateStr) {
      decision = 'promised';
    }

    rows.push({
      member_id: m.id,
      member_code: m.member_code,
      full_name: m.full_name,
      has_photo: m.has_photo,
      phone: m.phone,
      derivedStatus: m.derived.derivedStatus,
      daysLate: m.derived.daysLate,
      balance: saved?.balance_snapshot ?? m.derived.balance,
      messagesSent: m.msgStats.totalSent,
      paidOnDateAmount: paidTodayAmt,
      decision,
      promise_date: saved?.promise_date ?? (decision === 'promised' ? m.promise_until : null),
      note: saved?.note ?? null,
    });
  }

  // Sort undecided / overdue first, paid today at the bottom
  rows.sort((a, b) => {
    const aPaid = a.decision === 'paid' ? 1 : 0;
    const bPaid = b.decision === 'paid' ? 1 : 0;
    return aPaid - bPaid || b.daysLate - a.daysLate || a.full_name.localeCompare(b.full_name);
  });

  const dash = await getDashboardData(today());

  res.json({
    ok: true,
    data: {
      date: dateStr,
      close: closeRow,
      rows,
      collectedOnDate,
      postClosePaymentsCount,
      unclosedDays: dash.unclosedDays,
    },
  });
});

closeRouter.post('/:date/decision', requireAuth, async (req, res) => {
  const dateStr = String(req.params.date);
  if (!isValidYMD(dateStr)) {
    res.status(400).json({ ok: false, error: { code: 'INVALID_DATE', message: 'Invalid date.' } });
    return;
  }

  const schema = z
    .object({
      member_id: z.string().min(1),
      decision: z.enum(['paid', 'unpaid', 'promised']),
      promise_date: z.string().refine(isValidYMD).optional().nullable(),
      note: z.string().max(400).optional().nullable(),
    })
    .strict();

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Invalid decision.' } });
    return;
  }

  if (parsed.data.decision === 'promised') {
    if (!parsed.data.promise_date) {
      res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Pick a promise date.' } });
      return;
    }
    const minDate = addDays(dateStr, 1);
    const maxDate = addDays(dateStr, 30);
    if (parsed.data.promise_date < minDate || parsed.data.promise_date > maxDate) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION', message: 'Promise date must be between tomorrow and 30 days ahead.' },
      });
      return;
    }
  }

  const existingClose = await db.queryOne<{ id: string }>(`SELECT id FROM daily_closes WHERE close_date = ?`, [dateStr]);
  if (existingClose) {
    res.status(400).json({ ok: false, error: { code: 'ALREADY_CLOSED', message: 'This day is already closed.' } });
    return;
  }

  const draftId = `draft:${dateStr}`;
  await db.tx(async (tx) => {
    await tx.run(`DELETE FROM daily_close_items WHERE close_id = ? AND member_id = ?`, [
      draftId,
      parsed.data.member_id,
    ]);
    await tx.run(
      `INSERT INTO daily_close_items (id, close_id, member_id, decision, promise_date, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        draftId,
        parsed.data.member_id,
        parsed.data.decision,
        parsed.data.decision === 'promised' ? parsed.data.promise_date ?? null : null,
        parsed.data.note?.trim() || null,
      ]
    );

    if (parsed.data.decision === 'promised' && parsed.data.promise_date) {
      await tx.run(
        `UPDATE members SET promise_until = ?, promise_note = ?, updated_at = ? WHERE id = ?`,
        [parsed.data.promise_date, parsed.data.note?.trim() || null, new Date().toISOString(), parsed.data.member_id]
      );
    }
  });

  res.json({ ok: true, data: { saved: true } });
});

closeRouter.post('/:date/commit', requireAuth, async (req, res) => {
  const dateStr = String(req.params.date);
  if (!isValidYMD(dateStr)) {
    res.status(400).json({ ok: false, error: { code: 'INVALID_DATE', message: 'Invalid date.' } });
    return;
  }

  const schema = z
    .object({
      note: z.string().max(400).optional().nullable(),
      items: z
        .array(
          z.object({
            member_id: z.string().min(1),
            decision: z.enum(['paid', 'unpaid', 'promised']),
            balance_snapshot: z.number().int().min(0),
            days_late_snapshot: z.number().int().min(0),
            promise_date: z.string().nullable().optional(),
            note: z.string().nullable().optional(),
          })
        )
        .optional(),
    })
    .strict();

  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Invalid close request.' } });
    return;
  }

  const existing = await db.queryOne<{ id: string }>(`SELECT id FROM daily_closes WHERE close_date = ?`, [dateStr]);
  if (existing) {
    res.status(400).json({ ok: false, error: { code: 'ALREADY_CLOSED', message: 'This day is already closed.' } });
    return;
  }

  const closeId = crypto.randomUUID();
  const user = req.user!;
  const items = parsed.data.items ?? [];

  const paidRows = items.filter((i) => i.decision === 'paid').length;
  const unpaidRows = items.filter((i) => i.decision === 'unpaid').length;
  const promisedRows = items.filter((i) => i.decision === 'promised').length;

  const collectedRow = await db.queryOne<{ total: number | string }>(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE paid_on = ? AND voided = 0 AND is_historical = 0`,
    [dateStr]
  );
  const collectedAmount = Number(collectedRow?.total ?? 0);

  await db.tx(async (tx) => {
    await tx.run(
      `INSERT INTO daily_closes (id, close_date, closed_by, closed_at, collected_amount, paid_count, unpaid_count, promised_count, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        closeId,
        dateStr,
        user.full_name,
        new Date().toISOString(),
        collectedAmount,
        paidRows,
        unpaidRows,
        promisedRows,
        parsed.data.note?.trim() || null,
      ]
    );

    await tx.run(`DELETE FROM daily_close_items WHERE close_id = ?`, [`draft:${dateStr}`]);

    for (const item of items) {
      await tx.run(
        `INSERT INTO daily_close_items (id, close_id, member_id, decision, balance_snapshot, days_late_snapshot, promise_date, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          closeId,
          item.member_id,
          item.decision,
          item.balance_snapshot,
          item.days_late_snapshot,
          item.promise_date ?? null,
          item.note ?? null,
        ]
      );

      if (item.decision === 'promised' && item.promise_date) {
        await tx.run(
          `UPDATE members SET promise_until = ?, promise_note = ?, updated_at = ? WHERE id = ?`,
          [item.promise_date, item.note ?? null, new Date().toISOString(), item.member_id]
        );
      }
    }

    await logActivity(
      {
        userId: user.id,
        userName: user.full_name,
        action: 'daily_close_done',
        entityType: 'daily_close',
        entityId: closeId,
        summary: `${user.full_name} closed ${formatShortDate(dateStr)}: Paid ${paidRows}, Unpaid ${unpaidRows}, Promised ${promisedRows}.`,
      },
      tx
    );
  });

  res.json({ ok: true, data: { id: closeId } });
});

closeRouter.post('/:date/reopen', requireAuth, async (req, res) => {
  const dateStr = String(req.params.date);
  const schema = z.object({ reason: z.string().trim().min(5, 'Enter a reason (at least 5 characters).') }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Reason required.' },
    });
    return;
  }

  const closeRow = await db.queryOne<{ id: string }>(`SELECT id FROM daily_closes WHERE close_date = ?`, [dateStr]);
  if (!closeRow) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Daily close not found.' } });
    return;
  }

  await db.tx(async (tx) => {
    await tx.run(`DELETE FROM daily_close_items WHERE close_id = ?`, [closeRow.id]);
    await tx.run(`DELETE FROM daily_closes WHERE id = ?`, [closeRow.id]);
    await logActivity(
      {
        userId: req.user!.id,
        userName: req.user!.full_name,
        action: 'daily_close_reopened',
        entityType: 'daily_close',
        entityId: closeRow.id,
        summary: `${req.user!.full_name} reopened ${formatHuman(dateStr)} Daily Close: ${parsed.data.reason}`,
      },
      tx
    );
  });

  res.json({ ok: true, data: { reopened: true } });
});
