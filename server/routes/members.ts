import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { APP_CONFIG } from '../config.ts';
import { db } from '../db/adapter.ts';
import { requireAuth } from '../middleware/auth.ts';
import { logActivity } from '../services/audit.ts';
import {
  addMonthsClamped,
  dayOfMonth,
  formatHuman,
  isValidYMD,
  parseFlexibleDate,
  today,
} from '../services/dates.ts';
import {
  deriveMemberState,
  ensureCycles,
  freezeMember,
  getMemberEnrichedList,
  makeInactiveMember,
  nextMemberCode,
  reactivateMember,
  recordPayment,
  unfreezeMember,
  type FeeCycleRow,
  type MemberRow,
  type PaymentRow,
} from '../services/fees.ts';
import { dispatchImmediateConfirmationEmail, queuePaidConfirmation } from '../services/messaging.ts';
import { normalisePhone } from '../services/phone.ts';
import { getAllSettings } from '../services/settings.ts';

export const membersRouter = Router();

const createMemberSchema = z
  .object({
    full_name: z.string().trim().min(2, 'Enter the member name.'),
    phone: z.string().trim().min(1, 'Enter a mobile number.'),
    email: z.string().trim().email('Enter a valid email address.').optional().or(z.literal('')).nullable(),
    join_date: z.string().refine(isValidYMD, 'Choose a valid join date.'),
    monthly_fee: z.number().int().min(0).max(500000),
    discount: z.number().int().min(0).max(500000).default(0),
    notes: z.string().max(2000).optional().nullable(),
    first_month_paid: z.boolean().default(true),
    method: z.enum(['cash', 'easypaisa', 'jazzcash', 'bank', 'other']).default('cash'),
    device_user_id: z.string().trim().max(64).optional().nullable(),
    photo_data: z.string().optional().nullable(),
  })
  .strict();

const updateMemberSchema = z
  .object({
    full_name: z.string().trim().min(2).optional(),
    phone: z.string().trim().optional(),
    email: z.string().trim().email('Enter a valid email address.').optional().or(z.literal('')).nullable(),
    monthly_fee: z.number().int().min(0).max(500000).optional(),
    discount: z.number().int().min(0).max(500000).optional(),
    notes: z.string().max(2000).optional().nullable(),
    messages_enabled: z.number().int().min(0).max(1).optional(),
    device_user_id: z.string().trim().max(64).optional().nullable(),
  })
  .strict();

function validatePhotoData(dataUrl: string | null | undefined): string | null {
  if (!dataUrl) return null;
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Photo must be a JPEG, PNG, or WebP image.');
  }
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.byteLength > APP_CONFIG.maxPhotoBytes) {
    throw new Error('Photo is too large. Maximum size is 90 KB.');
  }
  return dataUrl;
}

membersRouter.get('/', requireAuth, async (req, res) => {
  const todayStr = today();
  const enriched = await getMemberEnrichedList(todayStr);

  const counts = {
    all: enriched.length,
    overdue: enriched.filter((m) => m.derived.derivedStatus === 'overdue').length,
    due_today: enriched.filter((m) => m.derived.derivedStatus === 'due_today').length,
    due_soon: enriched.filter((m) => m.derived.derivedStatus === 'due_soon').length,
    paid: enriched.filter((m) => m.derived.derivedStatus === 'paid').length,
    partial: enriched.filter((m) => m.derived.isPartial).length,
    frozen: enriched.filter((m) => m.status === 'frozen').length,
    inactive: enriched.filter((m) => m.status === 'inactive').length,
  };

  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'due_date';

  let list = enriched;

  if (statusFilter && statusFilter !== 'all') {
    if (statusFilter === 'partial') {
      list = list.filter((m) => m.derived.isPartial);
    } else if (statusFilter === 'frozen' || statusFilter === 'inactive') {
      list = list.filter((m) => m.status === statusFilter);
    } else {
      list = list.filter((m) => m.derived.derivedStatus === statusFilter);
    }
  }

  if (search) {
    const searchDigits = search.replace(/\D/g, '');
    list = list.filter((m) => {
      if (m.full_name.toLowerCase().includes(search)) return true;
      if (m.member_code.toLowerCase().includes(search)) return true;
      if (m.email && m.email.toLowerCase().includes(search)) return true;
      if (m.phone && m.phone.includes(search)) return true;
      if (searchDigits && m.phone) {
        const phoneDigits = m.phone.replace(/\D/g, '');
        const localDigits = phoneDigits.startsWith('92') ? '0' + phoneDigits.slice(2) : phoneDigits;
        if (phoneDigits.includes(searchDigits) || localDigits.includes(searchDigits)) return true;
      }
      return false;
    });
  }

  list = [...list].sort((a, b) => {
    if (sort === 'name') return a.full_name.localeCompare(b.full_name);
    if (sort === 'days_late') return b.derived.daysLate - a.derived.daysLate || a.full_name.localeCompare(b.full_name);
    if (sort === 'join_date') return b.join_date.localeCompare(a.join_date);
    // Default due_date: overdue first, then due_today, due_soon, paid, frozen, inactive
    const da = a.derived.nextDueDate ?? '9999-12-31';
    const dbDate = b.derived.nextDueDate ?? '9999-12-31';
    return da.localeCompare(dbDate) || a.full_name.localeCompare(b.full_name);
  });

  res.json({ ok: true, data: { members: list, counts } });
});

membersRouter.get('/check-phone', requireAuth, async (req, res) => {
  const raw = typeof req.query.phone === 'string' ? req.query.phone : '';
  const excludeId = typeof req.query.exclude_id === 'string' ? req.query.exclude_id : null;
  const phoneRes = normalisePhone(raw);
  if (!phoneRes.ok) {
    res.json({ ok: true, data: { valid: false, error: phoneRes.error, duplicate: null } });
    return;
  }
  const existing = await db.queryOne<{ id: string; full_name: string; member_code: string }>(
    `SELECT id, full_name, member_code FROM members WHERE phone = ?`,
    [phoneRes.e164]
  );
  const dup = existing && existing.id !== excludeId ? existing : null;
  res.json({ ok: true, data: { valid: true, e164: phoneRes.e164, duplicate: dup } });
});

membersRouter.post('/', requireAuth, async (req, res) => {
  const parsed = createMemberSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Invalid member fields.' },
    });
    return;
  }

  const phoneRes = normalisePhone(parsed.data.phone);
  if (!phoneRes.ok) {
    res.status(400).json({ ok: false, error: { code: 'INVALID_PHONE', message: phoneRes.error } });
    return;
  }

  let validPhoto: string | null = null;
  try {
    validPhoto = validatePhotoData(parsed.data.photo_data);
  } catch (err) {
    res.status(400).json({ ok: false, error: { code: 'INVALID_PHOTO', message: (err as Error).message } });
    return;
  }

  const user = req.user!;
  const memberId = crypto.randomUUID();
  const anchorDay = dayOfMonth(parsed.data.join_date);
  const nowIso = new Date().toISOString();

  try {
    const out = await db.tx(async (tx) => {
      const memberCode = await nextMemberCode(tx);
      const email = parsed.data.email?.trim() || null;

      await tx.run(
        `INSERT INTO members (id, member_code, full_name, phone, email, photo_data, join_date, anchor_day, status, monthly_fee, discount, notes, is_test, messages_enabled, device_user_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, 0, 1, ?, ?, ?, ?)`,
        [
          memberId,
          memberCode,
          parsed.data.full_name,
          phoneRes.e164,
          email,
          validPhoto,
          parsed.data.join_date,
          anchorDay,
          parsed.data.monthly_fee,
          parsed.data.discount,
          parsed.data.notes?.trim() || null,
          parsed.data.device_user_id?.trim() || null,
          user.full_name,
          nowIso,
          nowIso,
        ]
      );

      await ensureCycles(memberId, today(), tx);

      await logActivity(
        {
          userId: user.id,
          userName: user.full_name,
          action: 'member_created',
          entityType: 'member',
          entityId: memberId,
          summary: `${user.full_name} added member ${parsed.data.full_name} (${memberCode}).`,
        },
        tx
      );

      let confirmation: { emailMessageId: string; emailStatus: string; whatsappMessageId: string } | null = null;
      const netFee = Math.max(0, parsed.data.monthly_fee - parsed.data.discount);
      if (parsed.data.first_month_paid && netFee > 0) {
        const payRes = await recordPayment(
          {
            memberId,
            amount: netFee,
            method: parsed.data.method,
            paidOn: parsed.data.join_date,
            note: 'First month at joining',
            recordedByUserId: user.id,
            recordedByName: user.full_name,
          },
          tx
        );
        confirmation = await queuePaidConfirmation(payRes, tx);
      }

      return { memberId, memberCode, confirmation };
    });

    if (out.confirmation) {
      await dispatchImmediateConfirmationEmail(out.confirmation.emailMessageId, out.confirmation.emailStatus);
    }

    res.json({ ok: true, data: { id: out.memberId, member_code: out.memberCode } });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: { code: 'CREATE_FAILED', message: err instanceof Error ? err.message : 'Could not add member.' },
    });
  }
});

membersRouter.get('/:id', requireAuth, async (req, res) => {
  const memberId = String(req.params.id);
  const todayStr = today();
  const member = await db.queryOne<MemberRow>('SELECT * FROM members WHERE id = ?', [memberId]);
  if (!member) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Member not found.' } });
    return;
  }

  if (member.status === 'active') {
    await ensureCycles(member.id, todayStr);
  }

  const [cycles, payments, allocations, messages] = await Promise.all([
    db.query<FeeCycleRow>(
      `SELECT * FROM fee_cycles WHERE member_id = ? ORDER BY due_date DESC`,
      [member.id]
    ),
    db.query<PaymentRow>(
      `SELECT * FROM payments WHERE member_id = ? ORDER BY paid_on DESC, recorded_at DESC`,
      [member.id]
    ),
    db.query<{ id: string; payment_id: string; cycle_id: string; amount: number }>(
      `SELECT pa.* FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id WHERE p.member_id = ? AND p.voided = 0`,
      [member.id]
    ),
    db.query(
      `SELECT * FROM messages WHERE member_id = ? ORDER BY created_at DESC LIMIT 200`,
      [member.id]
    ),
  ]);

  const derived = deriveMemberState(member, cycles, todayStr);
  const yearPrefix = todayStr.slice(0, 4);
  const paidThisYear = payments
    .filter((p) => p.voided === 0 && p.is_historical === 0 && p.paid_on.startsWith(yearPrefix))
    .reduce((s, p) => s + Number(p.amount), 0);

  const sentMessages = (messages as Array<{ status: string }>).filter((m) => m.status === 'sent').length;

  res.json({
    ok: true,
    data: {
      member: {
        ...member,
        has_photo: Boolean(member.photo_data),
        photo_data: undefined,
      },
      derived,
      paidThisYear,
      sentMessages,
      cycles,
      payments,
      allocations,
      messages,
    },
  });
});

membersRouter.patch('/:id', requireAuth, async (req, res) => {
  const memberId = String(req.params.id);
  const parsed = updateMemberSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Invalid member changes.' },
    });
    return;
  }

  const existing = await db.queryOne<MemberRow>('SELECT * FROM members WHERE id = ?', [memberId]);
  if (!existing) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Member not found.' } });
    return;
  }

  let nextPhone = existing.phone;
  if (parsed.data.phone !== undefined) {
    const p = normalisePhone(parsed.data.phone);
    if (!p.ok) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_PHONE', message: p.error } });
      return;
    }
    nextPhone = p.e164;
  }

  const nextName = parsed.data.full_name ?? existing.full_name;
  const nextEmail = parsed.data.email === undefined ? existing.email : parsed.data.email?.trim() || null;
  const nextFee = parsed.data.monthly_fee ?? existing.monthly_fee;
  const nextDiscount = parsed.data.discount ?? existing.discount;
  const nextNotes = parsed.data.notes === undefined ? existing.notes : parsed.data.notes;
  const nextMsgEnabled = parsed.data.messages_enabled ?? existing.messages_enabled;
  const nextDeviceId =
    parsed.data.device_user_id === undefined ? existing.device_user_id : parsed.data.device_user_id?.trim() || null;

  const user = req.user!;
  const todayStr = today();
  const nowIso = new Date().toISOString();

  await db.tx(async (tx) => {
    await tx.run(
      `UPDATE members
       SET full_name = ?, phone = ?, email = ?, monthly_fee = ?, discount = ?, notes = ?, messages_enabled = ?, device_user_id = ?, updated_at = ?
       WHERE id = ?`,
      [nextName, nextPhone, nextEmail, nextFee, nextDiscount, nextNotes, nextMsgEnabled, nextDeviceId, nowIso, memberId]
    );

    // R7: Editing fee or discount updates ONLY completely unpaid cycles (amount_paid = 0) with due_date >= today
    if (nextFee !== existing.monthly_fee || nextDiscount !== existing.discount) {
      const newNet = Math.max(0, nextFee - nextDiscount);
      await tx.run(
        `UPDATE fee_cycles
         SET amount_due = ?
         WHERE member_id = ? AND status = 'open' AND amount_paid = 0 AND due_date >= ?`,
        [newNet, memberId, todayStr]
      );
    }

    await logActivity(
      {
        userId: user.id,
        userName: user.full_name,
        action: 'member_edited',
        entityType: 'member',
        entityId: memberId,
        summary: `${user.full_name} updated details for ${nextName}.`,
      },
      tx
    );
  });

  res.json({ ok: true, data: { updated: true } });
});

membersRouter.post('/:id/photo', requireAuth, async (req, res) => {
  const memberId = String(req.params.id);
  const member = await db.queryOne<MemberRow>('SELECT id, full_name FROM members WHERE id = ?', [memberId]);
  if (!member) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Member not found.' } });
    return;
  }

  const schema = z.object({ photo_data: z.string().nullable() }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Invalid photo upload.' } });
    return;
  }

  let cleanPhoto: string | null = null;
  try {
    cleanPhoto = validatePhotoData(parsed.data.photo_data);
  } catch (err) {
    res.status(400).json({ ok: false, error: { code: 'INVALID_PHOTO', message: (err as Error).message } });
    return;
  }

  await db.run(`UPDATE members SET photo_data = ?, updated_at = ? WHERE id = ?`, [
    cleanPhoto,
    new Date().toISOString(),
    memberId,
  ]);
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'member_photo_changed',
    entityType: 'member',
    entityId: memberId,
    summary: `${req.user!.full_name} ${cleanPhoto ? 'updated' : 'removed'} the photo for ${member.full_name}.`,
  });

  res.json({ ok: true, data: { has_photo: Boolean(cleanPhoto) } });
});

membersRouter.get('/:id/photo', requireAuth, async (req, res) => {
  const row = await db.queryOne<{ photo_data: string | null; updated_at: string }>(
    'SELECT photo_data, updated_at FROM members WHERE id = ?',
    [String(req.params.id)]
  );
  if (!row || !row.photo_data) {
    res.status(404).end();
    return;
  }

  const match = row.photo_data.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(404).end();
    return;
  }

  const etag = `"${crypto.createHash('sha1').update(row.photo_data).digest('hex')}"`;
  if (req.headers['if-none-match'] === etag) {
    res.status(304).end();
    return;
  }

  const buf = Buffer.from(match[2], 'base64');
  res.setHeader('Content-Type', match[1]);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('ETag', etag);
  res.send(buf);
});

membersRouter.post('/:id/freeze', requireAuth, async (req, res) => {
  const schema = z.object({ start_date: z.string().refine(isValidYMD, 'Invalid start date.').optional() }).strict();
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Invalid freeze date.' } });
    return;
  }
  try {
    await freezeMember({
      memberId: String(req.params.id),
      startDate: parsed.data.start_date ?? today(),
      userId: req.user!.id,
      userName: req.user!.full_name,
    });
    res.json({ ok: true, data: { frozen: true } });
  } catch (err) {
    res.status(400).json({ ok: false, error: { code: 'FREEZE_FAILED', message: (err as Error).message } });
  }
});

membersRouter.post('/:id/unfreeze', requireAuth, async (req, res) => {
  const schema = z.object({ unfreeze_date: z.string().refine(isValidYMD).optional() }).strict();
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Invalid date.' } });
    return;
  }
  try {
    const out = await unfreezeMember({
      memberId: String(req.params.id),
      unfreezeDate: parsed.data.unfreeze_date ?? today(),
      userId: req.user!.id,
      userName: req.user!.full_name,
    });
    res.json({ ok: true, data: out });
  } catch (err) {
    res.status(400).json({ ok: false, error: { code: 'UNFREEZE_FAILED', message: (err as Error).message } });
  }
});

membersRouter.post('/:id/inactive', requireAuth, async (req, res) => {
  try {
    await makeInactiveMember({
      memberId: String(req.params.id),
      userId: req.user!.id,
      userName: req.user!.full_name,
    });
    res.json({ ok: true, data: { inactive: true } });
  } catch (err) {
    res.status(400).json({ ok: false, error: { code: 'FAILED', message: (err as Error).message } });
  }
});

membersRouter.post('/:id/reactivate', requireAuth, async (req, res) => {
  const schema = z.object({ next_due_date: z.string().refine(isValidYMD, 'Choose a valid next due date.') }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Invalid date.' },
    });
    return;
  }
  try {
    await reactivateMember({
      memberId: String(req.params.id),
      nextDueDate: parsed.data.next_due_date,
      userId: req.user!.id,
      userName: req.user!.full_name,
    });
    res.json({ ok: true, data: { active: true } });
  } catch (err) {
    res.status(400).json({ ok: false, error: { code: 'FAILED', message: (err as Error).message } });
  }
});

membersRouter.post('/:id/promise', requireAuth, async (req, res) => {
  const schema = z
    .object({
      promise_until: z.string().refine(isValidYMD, 'Choose a valid promise date.').nullable(),
      promise_note: z.string().max(300).optional().nullable(),
    })
    .strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Invalid promise date.' } });
    return;
  }

  const member = await db.queryOne<MemberRow>('SELECT id, full_name FROM members WHERE id = ?', [String(req.params.id)]);
  if (!member) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Member not found.' } });
    return;
  }

  await db.run(
    `UPDATE members SET promise_until = ?, promise_note = ?, updated_at = ? WHERE id = ?`,
    [parsed.data.promise_until, parsed.data.promise_note?.trim() || null, new Date().toISOString(), member.id]
  );

  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'member_promise_set',
    entityType: 'member',
    entityId: member.id,
    summary: parsed.data.promise_until
      ? `${req.user!.full_name} set promise date ${formatHuman(parsed.data.promise_until)} for ${member.full_name}.`
      : `${req.user!.full_name} cleared promise date for ${member.full_name}.`,
  });

  res.json({ ok: true, data: { promise_until: parsed.data.promise_until } });
});

membersRouter.post('/:id/writeoff', requireAuth, async (req, res) => {
  const schema = z.object({ reason: z.string().trim().min(5, 'Enter a short reason (at least 5 characters).') }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Reason required.' },
    });
    return;
  }

  const memberId = String(req.params.id);
  const member = await db.queryOne<MemberRow>('SELECT id, full_name FROM members WHERE id = ?', [memberId]);
  if (!member) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Member not found.' } });
    return;
  }

  await db.tx(async (tx) => {
    await tx.run(
      `UPDATE fee_cycles SET status = 'void' WHERE member_id = ? AND status = 'open' AND due_date <= ?`,
      [memberId, today()]
    );
    await logActivity(
      {
        userId: req.user!.id,
        userName: req.user!.full_name,
        action: 'member_writeoff',
        entityType: 'member',
        entityId: memberId,
        summary: `${req.user!.full_name} wrote off unpaid fees for ${member.full_name}: ${parsed.data.reason}`,
      },
      tx
    );
  });

  res.json({ ok: true, data: { writtenOff: true } });
});

membersRouter.delete('/:id', requireAuth, async (req, res) => {
  const memberId = String(req.params.id);
  const member = await db.queryOne<MemberRow>('SELECT id, full_name FROM members WHERE id = ?', [memberId]);
  if (!member) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Member not found.' } });
    return;
  }

  const payCount = await db.queryOne<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM payments WHERE member_id = ?`,
    [memberId]
  );
  if (Number(payCount?.cnt ?? 0) > 0) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'HAS_PAYMENTS',
        message: 'This member has payment records. Use Make inactive instead of removing.',
      },
    });
    return;
  }

  await db.tx(async (tx) => {
    await tx.run(`DELETE FROM messages WHERE member_id = ?`, [memberId]);
    await tx.run(`DELETE FROM fee_cycles WHERE member_id = ?`, [memberId]);
    await tx.run(`DELETE FROM daily_close_items WHERE member_id = ?`, [memberId]);
    await tx.run(`DELETE FROM attendance_logs WHERE member_id = ?`, [memberId]);
    await tx.run(`DELETE FROM members WHERE id = ?`, [memberId]);
    await logActivity(
      {
        userId: req.user!.id,
        userName: req.user!.full_name,
        action: 'member_removed',
        entityType: 'member',
        entityId: memberId,
        summary: `${req.user!.full_name} removed ${member.full_name}.`,
      },
      tx
    );
  });

  res.json({ ok: true, data: { deleted: true } });
});

membersRouter.get('/:id/cycles', requireAuth, async (req, res) => {
  const memberId = String(req.params.id);
  const member = await db.queryOne<MemberRow>('SELECT * FROM members WHERE id = ?', [memberId]);
  if (!member) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Member not found.' } });
    return;
  }
  const cycles = await ensureCycles(memberId, today());
  res.json({ ok: true, data: { cycles } });
});

// Import preview and commit (Section 5.5)
const importRowInputSchema = z.object({
  rowIndex: z.number().int(),
  full_name: z.string().optional().default(''),
  phone: z.string().optional().default(''),
  email: z.string().optional().default(''),
  join_date: z.string().optional().default(''),
  monthly_fee: z.union([z.string(), z.number()]).optional().default(''),
  last_paid_on: z.string().optional().default(''),
  notes: z.string().optional().default(''),
  excluded: z.boolean().optional().default(false),
});

membersRouter.post('/import/preview', requireAuth, async (req, res) => {
  const schema = z.object({ rows: z.array(importRowInputSchema).max(APP_CONFIG.maxImportRows) }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Invalid import payload.' } });
    return;
  }

  const settings = await getAllSettings();
  const todayStr = today();
  const existingPhones = new Set(
    (await db.query<{ phone: string | null }>('SELECT phone FROM members WHERE phone IS NOT NULL')).map((r) => r.phone!)
  );

  const seenPhones = new Set<string>();
  let readyCount = 0;
  let warningCount = 0;
  let errorCount = 0;
  const statusPreview = { paid: 0, due_soon: 0, overdue: 0 };

  const evaluated = parsed.data.rows.map((row) => {
    if (row.excluded) {
      return { ...row, status: 'excluded' as const, errors: [] as string[], warnings: [] as string[], derivedPreview: null };
    }

    const errors: string[] = [];
    const warnings: string[] = [];
    const name = row.full_name.trim();
    if (name.length < 2) errors.push('Missing name');

    const phoneRes = normalisePhone(row.phone);
    let cleanPhone: string | null = null;
    if (!phoneRes.ok) {
      errors.push('Invalid phone number');
    } else {
      cleanPhone = phoneRes.e164;
      if (existingPhones.has(cleanPhone)) errors.push('Phone already exists in database');
      else if (seenPhones.has(cleanPhone)) errors.push('Duplicate phone inside file');
      seenPhones.add(cleanPhone);
    }

    const email = row.email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      warnings.push('Email format looks unusual; will skip email');
    }
    if (!email) {
      warnings.push('No email address');
    }

    const joinDate = parseFlexibleDate(row.join_date) || (row.join_date.trim() ? null : todayStr);
    if (!joinDate) {
      errors.push('Invalid join date');
    }

    let lastPaidOn: string | null = null;
    if (row.last_paid_on.trim()) {
      lastPaidOn = parseFlexibleDate(row.last_paid_on);
      if (!lastPaidOn) errors.push('Invalid last paid date');
    }

    const feeRaw = String(row.monthly_fee).replace(/[^\d]/g, '');
    const fee = feeRaw ? Number(feeRaw) : settings.default_fee;
    if (Number.isNaN(fee) || fee < 0) errors.push('Invalid monthly fee');

    let derivedPreview: 'paid' | 'due_soon' | 'overdue' | null = null;
    if (errors.length === 0 && joinDate) {
      const anchor = dayOfMonth(joinDate);
      const cutoff = lastPaidOn || joinDate;
      let cur = joinDate;
      const cycles: FeeCycleRow[] = [];
      while (true) {
        const isPaid = cur <= cutoff;
        cycles.push({
          id: 'tmp',
          member_id: 'tmp',
          due_date: cur,
          amount_due: fee,
          amount_paid: isPaid ? fee : 0,
          status: isPaid ? 'paid' : 'open',
          paid_on: isPaid ? cur : null,
          created_at: '',
        });
        if (cur > todayStr) break;
        cur = addMonthsClamped(cur, 1, anchor);
      }
      const d = deriveMemberState({ status: 'active', monthly_fee: fee, discount: 0 }, cycles, todayStr);
      if (d.derivedStatus === 'overdue') {
        derivedPreview = 'overdue';
        statusPreview.overdue += 1;
      } else if (d.derivedStatus === 'due_soon' || d.derivedStatus === 'due_today') {
        derivedPreview = 'due_soon';
        statusPreview.due_soon += 1;
      } else {
        derivedPreview = 'paid';
        statusPreview.paid += 1;
      }
    }

    const rowStatus = errors.length > 0 ? 'error' : warnings.length > 0 ? 'warning' : 'ok';
    if (rowStatus === 'error') errorCount += 1;
    else if (rowStatus === 'warning') {
      warningCount += 1;
      readyCount += 1;
    } else {
      readyCount += 1;
    }

    return {
      rowIndex: row.rowIndex,
      full_name: name,
      phone: cleanPhone ?? row.phone,
      email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '',
      join_date: joinDate ?? row.join_date,
      monthly_fee: fee,
      last_paid_on: lastPaidOn ?? '',
      notes: row.notes.trim(),
      status: rowStatus,
      errors,
      warnings,
      derivedPreview,
    };
  });

  res.json({
    ok: true,
    data: {
      rows: evaluated,
      counts: { ready: readyCount, warnings: warningCount, errors: errorCount },
      statusPreview,
    },
  });
});

membersRouter.post('/import/commit', requireAuth, async (req, res) => {
  const schema = z
    .object({
      rows: z.array(importRowInputSchema).max(APP_CONFIG.maxImportRows),
      messages_start_date: z.string().refine(isValidYMD, 'Invalid start date.'),
      messages_enabled: z.boolean(),
    })
    .strict();

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Invalid import commit data.' } });
    return;
  }

  const settings = await getAllSettings();
  const todayStr = today();
  const user = req.user!;

  const importedCount = await db.tx(async (tx) => {
    const existingPhones = new Set(
      (await tx.query<{ phone: string | null }>('SELECT phone FROM members WHERE phone IS NOT NULL')).map((r) => r.phone!)
    );

    const existingCodes = await tx.query<{ member_code: string }>('SELECT member_code FROM members');
    let maxNum = 0;
    for (const r of existingCodes) {
      const m = r.member_code.match(/^FF-(\d+)$/);
      if (m && Number(m[1]) > maxNum) maxNum = Number(m[1]);
    }

    let count = 0;
    const nowIso = new Date().toISOString();

    for (const row of parsed.data.rows) {
      if (row.excluded) continue;
      const name = row.full_name.trim();
      if (name.length < 2) continue;
      const phoneRes = normalisePhone(row.phone);
      if (!phoneRes.ok) continue;
      if (existingPhones.has(phoneRes.e164)) continue;

      const joinDate = parseFlexibleDate(row.join_date) || todayStr;
      const lastPaidOn = row.last_paid_on.trim() ? parseFlexibleDate(row.last_paid_on) : null;
      const feeRaw = String(row.monthly_fee).replace(/[^\d]/g, '');
      const fee = feeRaw ? Number(feeRaw) : settings.default_fee;
      const email = row.email.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email.trim()) ? row.email.trim() : null;

      maxNum += 1;
      const memberCode = `FF-${String(maxNum).padStart(4, '0')}`;
      const memberId = crypto.randomUUID();
      const anchor = dayOfMonth(joinDate);

      existingPhones.add(phoneRes.e164);

      await tx.run(
        `INSERT INTO members (id, member_code, full_name, phone, email, photo_data, join_date, anchor_day, status, monthly_fee, discount, notes, is_test, messages_enabled, messages_start_date, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'active', ?, 0, ?, 0, ?, ?, ?, ?, ?)`,
        [
          memberId,
          memberCode,
          name,
          phoneRes.e164,
          email,
          joinDate,
          anchor,
          fee,
          row.notes.trim() || null,
          parsed.data.messages_enabled ? 1 : 0,
          parsed.data.messages_start_date,
          user.full_name,
          nowIso,
          nowIso,
        ]
      );

      // Build cycles and mark historical cycles <= cutoff as paid (is_historical = 1 so excluded from revenue)
      const cutoff = lastPaidOn || joinDate;
      let cur = joinDate;
      while (true) {
        const cycleId = crypto.randomUUID();
        const isPaid = cur <= cutoff;
        await tx.run(
          `INSERT INTO fee_cycles (id, member_id, due_date, amount_due, amount_paid, status, paid_on, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [cycleId, memberId, cur, fee, isPaid ? fee : 0, isPaid ? 'paid' : 'open', isPaid ? cur : null, nowIso]
        );

        if (isPaid && fee > 0) {
          const paymentId = crypto.randomUUID();
          await tx.run(
            `INSERT INTO payments (id, member_id, amount, method, paid_on, note, recorded_by, recorded_at, is_historical, voided)
             VALUES (?, ?, ?, 'cash', ?, 'Imported history', ?, ?, 1, 0)`,
            [paymentId, memberId, fee, cur, user.full_name, nowIso]
          );
          await tx.run(
            `INSERT INTO payment_allocations (id, payment_id, cycle_id, amount) VALUES (?, ?, ?, ?)`,
            [crypto.randomUUID(), paymentId, cycleId, fee]
          );
        }

        if (cur > todayStr) break;
        cur = addMonthsClamped(cur, 1, anchor);
      }

      count += 1;
    }

    await logActivity(
      {
        userId: user.id,
        userName: user.full_name,
        action: 'members_imported',
        summary: `Imported ${count} members.`,
      },
      tx
    );

    return count;
  });

  res.json({ ok: true, data: { imported: importedCount } });
});
