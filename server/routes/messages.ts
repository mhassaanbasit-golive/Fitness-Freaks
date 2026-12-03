import { Router } from 'express';
import { z } from 'zod';
import { APP_CONFIG } from '../config.ts';
import { db } from '../db/adapter.ts';
import { requireAuth } from '../middleware/auth.ts';
import { logActivity } from '../services/audit.ts';
import { addDays, today } from '../services/dates.ts';
import { sendMessageRowNow, sendQueuedEmails } from '../services/mailer.ts';
import { createManualMessage, planAndRunDailyJob } from '../services/messaging.ts';

export const messagesRouter = Router();

messagesRouter.get('/summary', requireAuth, async (_req, res) => {
  const todayStr = today();
  const [todayCounts, waPendingRow, emailQueuedRow] = await Promise.all([
    db.query<{ channel: string; status: string; cnt: number | string }>(
      `SELECT channel, status, COUNT(*) AS cnt FROM messages WHERE planned_for = ? GROUP BY channel, status`,
      [todayStr]
    ),
    db.queryOne<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM messages WHERE channel = 'whatsapp' AND status = 'pending'`
    ),
    db.queryOne<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM messages WHERE channel = 'email' AND status = 'queued'`
    ),
  ]);

  let plannedToday = 0;
  let emailsSent = 0;
  let emailsFailed = 0;
  let whatsappSent = 0;

  for (const r of todayCounts) {
    const c = Number(r.cnt);
    plannedToday += c;
    if (r.channel === 'email' && r.status === 'sent') emailsSent += c;
    if (r.channel === 'email' && r.status === 'failed') emailsFailed += c;
    if (r.channel === 'whatsapp' && r.status === 'sent') whatsappSent += c;
  }

  res.json({
    ok: true,
    data: {
      plannedToday,
      emailsSent,
      emailsFailed,
      emailsQueued: Number(emailQueuedRow?.cnt ?? 0),
      whatsappPending: Number(waPendingRow?.cnt ?? 0),
      whatsappSent,
    },
  });
});

messagesRouter.get('/', requireAuth, async (req, res) => {
  const channel = typeof req.query.channel === 'string' && req.query.channel !== 'all' ? req.query.channel : null;
  const status = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : null;
  const type = typeof req.query.type === 'string' && req.query.type !== 'all' ? req.query.type : null;
  const dateFilter = typeof req.query.date === 'string' ? req.query.date : 'all';
  const memberId = typeof req.query.member_id === 'string' ? req.query.member_id : null;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const where: string[] = ['1=1'];
  const params: unknown[] = [];

  if (channel) {
    where.push('msg.channel = ?');
    params.push(channel);
  }
  if (status) {
    where.push('msg.status = ?');
    params.push(status);
  }
  if (type) {
    where.push('msg.type = ?');
    params.push(type);
  }
  if (memberId) {
    where.push('msg.member_id = ?');
    params.push(memberId);
  }
  const todayStr = today();
  if (dateFilter === 'today') {
    where.push('msg.planned_for = ?');
    params.push(todayStr);
  } else if (dateFilter === '7d') {
    where.push('msg.planned_for >= ?');
    params.push(addDays(todayStr, -6));
  }
  if (search) {
    where.push('(LOWER(m.full_name) LIKE ? OR LOWER(m.member_code) LIKE ? OR msg.body LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  const rows = await db.query<{
    id: string;
    member_id: string;
    member_name: string | null;
    member_code: string | null;
    member_phone: string | null;
    has_photo: number;
    type: string;
    channel: string;
    planned_for: string;
    status: string;
    subject: string | null;
    body: string;
    html: string | null;
    to_address: string | null;
    error: string | null;
    attempts: number;
    days_late: number | null;
    amount: number | null;
    sent_at: string | null;
    sent_by: string | null;
    scheduled_at: string | null;
    created_at: string;
  }>(
    `SELECT msg.id, msg.member_id, m.full_name AS member_name, m.member_code AS member_code, m.phone AS member_phone,
            CASE WHEN m.photo_data IS NOT NULL THEN 1 ELSE 0 END AS has_photo,
            msg.type, msg.channel, msg.planned_for, msg.status, msg.subject, msg.body, msg.html, msg.to_address,
            msg.error, msg.attempts, msg.days_late, msg.amount, msg.scheduled_at, msg.sent_at, msg.sent_by, msg.created_at
     FROM messages msg
     LEFT JOIN members m ON m.id = msg.member_id
     WHERE ${where.join(' AND ')}
     ORDER BY
       CASE WHEN msg.channel = 'whatsapp' AND msg.status = 'pending' THEN
         CASE msg.type
           WHEN 'overdue' THEN 1
           WHEN 'pre_due' THEN 2
           WHEN 'paid_confirmation' THEN 3
           ELSE 4
         END
       ELSE 5 END ASC,
       msg.planned_for DESC,
       msg.created_at DESC
     LIMIT 600`,
    params
  );

  res.json({ ok: true, data: { messages: rows } });
});

messagesRouter.post('/:id/whatsapp-sent', requireAuth, async (req, res) => {
  const id = String(req.params.id);
  const msg = await db.queryOne<{ id: string; member_id: string }>(
    `SELECT id, member_id FROM messages WHERE id = ? AND channel = 'whatsapp'`,
    [id]
  );
  if (!msg) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Message not found.' } });
    return;
  }
  const nowIso = new Date().toISOString();
  await db.run(
    `UPDATE messages SET status = 'sent', sent_at = ?, sent_by = ?, error = NULL WHERE id = ?`,
    [nowIso, req.user!.full_name, id]
  );

  const member = await db.queryOne<{ full_name: string }>('SELECT full_name FROM members WHERE id = ?', [msg.member_id]);
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'whatsapp_sent',
    entityType: 'message',
    entityId: id,
    summary: `${req.user!.full_name} marked WhatsApp sent to ${member?.full_name ?? 'member'}.`,
  });

  res.json({ ok: true, data: { status: 'sent', sent_at: nowIso } });
});

messagesRouter.post('/:id/whatsapp-skip', requireAuth, async (req, res) => {
  const schema = z.object({ reason: z.string().max(200).optional() }).strict();
  const parsed = schema.safeParse(req.body ?? {});
  const id = String(req.params.id);
  const msg = await db.queryOne<{ id: string; member_id: string }>(
    `SELECT id, member_id FROM messages WHERE id = ? AND channel = 'whatsapp'`,
    [id]
  );
  if (!msg) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Message not found.' } });
    return;
  }

  const reason = parsed.success && parsed.data.reason?.trim() ? parsed.data.reason.trim() : 'Skipped by staff';
  await db.run(
    `UPDATE messages SET status = 'skipped', sent_by = ?, error = ? WHERE id = ?`,
    [req.user!.full_name, reason, id]
  );

  const member = await db.queryOne<{ full_name: string }>('SELECT full_name FROM members WHERE id = ?', [msg.member_id]);
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'whatsapp_skipped',
    entityType: 'message',
    entityId: id,
    summary: `${req.user!.full_name} skipped WhatsApp for ${member?.full_name ?? 'member'}: ${reason}`,
  });

  res.json({ ok: true, data: { status: 'skipped' } });
});

messagesRouter.post('/:id/undo', requireAuth, async (req, res) => {
  const id = String(req.params.id);
  const msg = await db.queryOne<{ id: string; channel: string }>(
    `SELECT id, channel FROM messages WHERE id = ? AND channel = 'whatsapp'`,
    [id]
  );
  if (!msg) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Message not found.' } });
    return;
  }
  await db.run(
    `UPDATE messages SET status = 'pending', sent_at = NULL, sent_by = NULL, error = NULL WHERE id = ?`,
    [id]
  );
  res.json({ ok: true, data: { status: 'pending' } });
});

messagesRouter.post('/:id/retry', requireAuth, async (req, res) => {
  const id = String(req.params.id);
  const result = await sendMessageRowNow(id);
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'email_retried',
    entityType: 'message',
    entityId: id,
    summary: `${req.user!.full_name} retried an email (${result.ok ? 'sent' : 'failed'}).`,
  });
  res.json({ ok: result.ok, data: result, error: result.ok ? undefined : { code: 'SEND_FAILED', message: result.error || 'Could not send email.' } });
});

messagesRouter.post('/retry-failed', requireAuth, async (req, res) => {
  await db.run(`UPDATE messages SET status = 'queued', attempts = 0 WHERE channel = 'email' AND status = 'failed'`);
  const summary = await sendQueuedEmails(APP_CONFIG.emailJobBudgetSeconds);
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'emails_retried_all',
    summary: `${req.user!.full_name} retried failed emails: ${summary.sent} sent, ${summary.failed} failed.`,
  });
  res.json({ ok: true, data: summary });
});

messagesRouter.post('/send-queued', requireAuth, async (req, res) => {
  const summary = await sendQueuedEmails(APP_CONFIG.emailJobBudgetSeconds);
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'emails_sent_queued',
    summary: `${req.user!.full_name} sent queued emails: ${summary.sent} sent, ${summary.failed} failed.`,
  });
  res.json({ ok: true, data: summary });
});

messagesRouter.post('/manual', requireAuth, async (req, res) => {
  const schema = z
    .object({
      member_id: z.string().min(1),
      channel: z.enum(['email', 'whatsapp']),
      text: z.string().trim().min(1, 'Write a message first.').max(2000),
      subject: z.string().trim().max(200).optional(),
      delay_minutes: z.number().int().min(0).max(1440).optional(),
    })
    .strict();

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Invalid message.' },
    });
    return;
  }

  try {
    const out = await createManualMessage({
      memberId: parsed.data.member_id,
      channel: parsed.data.channel,
      text: parsed.data.text,
      subject: parsed.data.subject,
      delayMinutes: parsed.data.delay_minutes,
      userId: req.user!.id,
      userName: req.user!.full_name,
    });
    res.json({ ok: true, data: out });
  } catch (err) {
    res.status(400).json({ ok: false, error: { code: 'MANUAL_SEND_FAILED', message: (err as Error).message } });
  }
});

messagesRouter.post('/run-daily', requireAuth, async (req, res) => {
  const result = await planAndRunDailyJob(today(), 'manual');
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'daily_job_manual',
    summary: `${req.user!.full_name} ran today's check: planned ${result.planned}, sent ${result.sent}, failed ${result.failed}.`,
  });
  res.json({ ok: true, data: result });
});
