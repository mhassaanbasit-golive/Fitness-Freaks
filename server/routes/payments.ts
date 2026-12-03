import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/adapter.ts';
import { can, requireAuth } from '../middleware/auth.ts';
import { isValidYMD, today } from '../services/dates.ts';
import { recordPayment, voidPayment } from '../services/fees.ts';
import { dispatchImmediateConfirmationEmail, queuePaidConfirmation } from '../services/messaging.ts';

export const paymentsRouter = Router();

const recordPaymentSchema = z
  .object({
    member_id: z.string().min(1),
    amount: z.number().int().positive('Amount must be greater than zero.'),
    method: z.enum(['cash', 'easypaisa', 'jazzcash', 'bank', 'other']),
    paid_on: z.string().refine(isValidYMD, 'Choose a valid payment date.'),
    note: z.string().max(400).optional().nullable(),
  })
  .strict();

const voidPaymentSchema = z
  .object({
    reason: z.string().trim().min(5, 'Reason must be at least 5 characters.'),
  })
  .strict();

paymentsRouter.get('/', requireAuth, async (req, res) => {
  const from = typeof req.query.from === 'string' && isValidYMD(req.query.from) ? req.query.from : null;
  const to = typeof req.query.to === 'string' && isValidYMD(req.query.to) ? req.query.to : null;
  const method = typeof req.query.method === 'string' && req.query.method !== 'all' ? req.query.method : null;
  const recordedBy = typeof req.query.recorded_by === 'string' && req.query.recorded_by !== 'all' ? req.query.recorded_by : null;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const includeVoided = req.query.include_voided === 'true' || req.query.include_voided === '1';

  const where: string[] = ['p.is_historical = 0'];
  const params: unknown[] = [];

  if (!includeVoided) {
    where.push('p.voided = 0');
  }
  if (from) {
    where.push('p.paid_on >= ?');
    params.push(from);
  }
  if (to) {
    where.push('p.paid_on <= ?');
    params.push(to);
  }
  if (method) {
    where.push('p.method = ?');
    params.push(method);
  }
  if (recordedBy) {
    where.push('LOWER(p.recorded_by) = ?');
    params.push(recordedBy.toLowerCase());
  }
  if (search) {
    where.push('(LOWER(m.full_name) LIKE ? OR LOWER(m.member_code) LIKE ? OR m.phone LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  const rows = await db.query<{
    id: string;
    member_id: string;
    member_name: string;
    member_code: string;
    amount: number;
    method: string;
    paid_on: string;
    note: string | null;
    recorded_by: string;
    recorded_at: string;
    voided: number;
    void_reason: string | null;
    voided_by: string | null;
    voided_at: string | null;
  }>(
    `SELECT p.*, m.full_name AS member_name, m.member_code AS member_code
     FROM payments p
     LEFT JOIN members m ON m.id = p.member_id
     WHERE ${where.join(' AND ')}
     ORDER BY p.paid_on DESC, p.recorded_at DESC
     LIMIT 1000`,
    params
  );

  // Also compute Today / Week / Month totals across non-voided, non-historical payments
  const todayStr = today();
  const weekPrefix = todayStr; // compute exact Monday..today
  const dObj = new Date(`${todayStr}T00:00:00Z`);
  const dow = dObj.getUTCDay();
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  dObj.setUTCDate(dObj.getUTCDate() + mondayOffset);
  const weekStart = dObj.toISOString().slice(0, 10);
  const monthPrefix = todayStr.slice(0, 7);

  const summaryPayments = await db.query<{ amount: number; method: string; paid_on: string }>(
    `SELECT amount, method, paid_on FROM payments WHERE voided = 0 AND is_historical = 0 AND paid_on >= ?`,
    [monthPrefix < weekStart ? `${monthPrefix}-01` : weekStart]
  );

  let totalToday = 0;
  let totalWeek = 0;
  let totalMonth = 0;
  const byMethod: Record<string, number> = { cash: 0, easypaisa: 0, jazzcash: 0, bank: 0, other: 0 };

  for (const sp of summaryPayments) {
    const amt = Number(sp.amount);
    if (sp.paid_on === todayStr) totalToday += amt;
    if (sp.paid_on >= weekStart && sp.paid_on <= weekPrefix) totalWeek += amt;
    if (sp.paid_on.startsWith(monthPrefix)) {
      totalMonth += amt;
      if (sp.method in byMethod) byMethod[sp.method] += amt;
    }
  }

  res.json({
    ok: true,
    data: {
      payments: rows,
      totals: {
        today: totalToday,
        week: totalWeek,
        month: totalMonth,
        byMethod,
      },
    },
  });
});

paymentsRouter.post('/', requireAuth, async (req, res) => {
  const user = req.user!;
  if (!can(user, 'record_payment')) {
    res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Not allowed.' } });
    return;
  }

  const parsed = recordPaymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Invalid payment details.' },
    });
    return;
  }

  try {
    const { result, confirmation } = await db.tx(async (tx) => {
      const paymentRes = await recordPayment(
        {
          memberId: parsed.data.member_id,
          amount: parsed.data.amount,
          method: parsed.data.method,
          paidOn: parsed.data.paid_on,
          note: parsed.data.note,
          recordedByUserId: user.id,
          recordedByName: user.full_name,
        },
        tx
      );
      const conf = await queuePaidConfirmation(paymentRes, tx);
      return { result: paymentRes, confirmation: conf };
    });

    const emailSendStatus = await dispatchImmediateConfirmationEmail(
      confirmation.emailMessageId,
      confirmation.emailStatus
    );

    res.json({
      ok: true,
      data: {
        payment: result.payment,
        nextDueDate: result.nextDueDate,
        remainingBalance: result.remainingBalance,
        isPartial: result.isPartial,
        emailStatus: emailSendStatus,
        whatsappMessageId: confirmation.whatsappMessageId,
      },
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: { code: 'PAYMENT_FAILED', message: err instanceof Error ? err.message : 'Could not save payment.' },
    });
  }
});

paymentsRouter.post('/:id/void', requireAuth, async (req, res) => {
  const user = req.user!;
  const parsed = voidPaymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Reason must be at least 5 characters.' },
    });
    return;
  }

  try {
    await voidPayment({
      paymentId: String(req.params.id),
      reason: parsed.data.reason,
      userId: user.id,
      userName: user.full_name,
    });
    res.json({ ok: true, data: { voided: true } });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: { code: 'VOID_FAILED', message: err instanceof Error ? err.message : 'Could not void payment.' },
    });
  }
});
