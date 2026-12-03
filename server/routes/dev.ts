import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { APP_CONFIG } from '../config.ts';
import { db } from '../db/adapter.ts';
import { runMigrations } from '../db/migrate.ts';
import { seedDatabase } from '../db/seed.ts';
import { getClientIp, requireAuth, requireDevUnlock, setDevCookie } from '../middleware/auth.ts';
import { ingestDevicePunches, linkDeviceUserId } from '../services/attendance.ts';
import { logActivity } from '../services/audit.ts';
import { constantTimeEqual, sha256Hex, signDevUnlockJwt } from '../services/crypto.ts';
import { isValidYMD, mostRecentSunday, today } from '../services/dates.ts';
import { sendQueuedEmails } from '../services/mailer.ts';
import { planAndRunDailyJob } from '../services/messaging.ts';
import { generateWeeklyReport } from '../services/report.ts';
import { getAllSettings, setSetting } from '../services/settings.ts';

export const devRouter = Router();

devRouter.use(requireAuth);

// Check availability (returns 404 if DEV_PASSCODE is unset)
devRouter.get('/status', async (req, res) => {
  if (!process.env.DEV_PASSCODE?.trim()) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Not found.' } });
    return;
  }
  const token = req.cookies?.[APP_CONFIG.devCookieName];
  const { verifyDevUnlockJwt } = await import('../services/crypto.ts');
  const unlocked = typeof token === 'string' && (await verifyDevUnlockJwt(token, req.user!.id));
  res.json({ ok: true, data: { unlocked } });
});

devRouter.post('/unlock', async (req, res) => {
  const expected = process.env.DEV_PASSCODE?.trim();
  if (!expected) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Not found.' } });
    return;
  }
  const schema = z.object({ passcode: z.string().min(1) }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Enter passcode.' } });
    return;
  }

  const rateKey = `dev:${req.user!.username}:${getClientIp(req)}`;
  const cutoff = new Date(Date.now() - APP_CONFIG.loginWindowMinutes * 60 * 1000).toISOString();
  const attempts = await db.query<{ success: number }>(
    `SELECT success FROM login_attempts WHERE key = ? AND attempted_at >= ? ORDER BY attempted_at DESC`,
    [rateKey, cutoff]
  );
  let failures = 0;
  for (const a of attempts) {
    if (a.success === 1) break;
    failures += 1;
  }
  if (failures >= APP_CONFIG.loginMaxAttempts) {
    res.status(429).json({ ok: false, error: { code: 'RATE_LIMITED', message: 'Too many tries. Wait 15 minutes.' } });
    return;
  }

  if (!constantTimeEqual(parsed.data.passcode, expected)) {
    await db.run(
      `INSERT INTO login_attempts (id, key, success, attempted_at) VALUES (?, ?, 0, ?)`,
      [crypto.randomUUID(), rateKey, new Date().toISOString()]
    );
    res.status(403).json({ ok: false, error: { code: 'INVALID_PASSCODE', message: 'Wrong developer passcode.' } });
    return;
  }

  await db.run(
    `INSERT INTO login_attempts (id, key, success, attempted_at) VALUES (?, ?, 1, ?)`,
    [crypto.randomUUID(), rateKey, new Date().toISOString()]
  );

  const jwt = await signDevUnlockJwt(req.user!.id);
  setDevCookie(req, res, jwt);

  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'dev_unlocked',
    summary: `Developer: ${req.user!.full_name} unlocked Developer Console.`,
  });

  res.json({ ok: true, data: { unlocked: true } });
});

devRouter.use(requireDevUnlock);

devRouter.get('/state', async (_req, res) => {
  const [settings, jobRuns, unmatchedPunches, members] = await Promise.all([
    getAllSettings(),
    db.query(`SELECT * FROM job_runs ORDER BY started_at DESC LIMIT 20`),
    db.query(
      `SELECT device_user_id, COUNT(*) AS punch_count, MAX(punched_at) AS last_punch
       FROM attendance_logs WHERE member_id IS NULL
       GROUP BY device_user_id`
    ),
    db.query<{ id: string; member_code: string; full_name: string; device_user_id: string | null }>(
      `SELECT id, member_code, full_name, device_user_id FROM members ORDER BY full_name ASC`
    ),
  ]);

  res.json({
    ok: true,
    data: {
      settings: {
        ...settings,
        device_api_key_hash: settings.device_api_key_hash ? '***configured***' : null,
      },
      jobRuns,
      unmatchedPunches,
      members,
    },
  });
});

devRouter.post('/time-travel', async (req, res) => {
  const schema = z
    .object({
      date: z.string().refine(isValidYMD).nullable(),
    })
    .strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Invalid date.' } });
    return;
  }

  await setSetting('dev_date_override', parsed.data.date, req.user!.full_name);
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'dev_time_travel',
    summary: parsed.data.date
      ? `Developer: Time travel activated to ${parsed.data.date}.`
      : 'Developer: Time travel deactivated (back to real time).',
  });

  res.json({ ok: true, data: { dev_date_override: parsed.data.date } });
});

devRouter.post('/run-daily', async (req, res) => {
  const dateStr = today();
  const out = await planAndRunDailyJob(dateStr, 'manual');
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'dev_run_daily',
    summary: `Developer: Ran daily job for ${dateStr} (planned ${out.planned}, sent ${out.sent}).`,
  });
  res.json({ ok: true, data: out });
});

devRouter.post('/run-weekly', async (req, res) => {
  const periodTo = mostRecentSunday(today());
  const out = await generateWeeklyReport({
    periodTo,
    trigger: 'manual',
    force: true,
    userId: req.user!.id,
    userName: `Developer: ${req.user!.full_name}`,
  });
  res.json({ ok: true, data: out });
});

devRouter.post('/device-settings', async (req, res) => {
  const schema = z
    .object({
      feature_attendance: z.boolean().optional(),
      device_lock_enabled: z.boolean().optional(),
      device_lock_grace_days: z.number().int().min(0).max(60).optional(),
    })
    .strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Invalid device setting.' } });
    return;
  }

  if (parsed.data.feature_attendance !== undefined) {
    await setSetting('feature_attendance', parsed.data.feature_attendance, req.user!.full_name);
  }
  if (parsed.data.device_lock_enabled !== undefined) {
    await setSetting('device_lock_enabled', parsed.data.device_lock_enabled, req.user!.full_name);
  }
  if (parsed.data.device_lock_grace_days !== undefined) {
    await setSetting('device_lock_grace_days', parsed.data.device_lock_grace_days, req.user!.full_name);
  }

  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'dev_device_settings',
    summary: `Developer: Updated biometric device settings.`,
  });
  res.json({ ok: true, data: { updated: true } });
});

devRouter.post('/device-key', async (req, res) => {
  const rawKey = `ff_dev_${crypto.randomBytes(24).toString('hex')}`;
  await setSetting('device_api_key_hash', sha256Hex(rawKey), req.user!.full_name);
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'dev_device_key_generated',
    summary: `Developer: Generated a new device API key.`,
  });
  res.json({ ok: true, data: { apiKey: rawKey } });
});

devRouter.post('/device-link', async (req, res) => {
  const schema = z.object({ device_user_id: z.string().min(1), member_id: z.string().min(1) }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Select a member and device ID.' } });
    return;
  }
  await linkDeviceUserId(parsed.data.device_user_id, parsed.data.member_id, req.user!.id, req.user!.full_name);
  res.json({ ok: true, data: { linked: true } });
});

devRouter.post('/device-import', async (req, res) => {
  const schema = z
    .object({
      punches: z
        .array(z.object({ device_user_id: z.string().min(1), timestamp: z.string().min(1) }))
        .max(APP_CONFIG.maxDevicePunchesBatch),
    })
    .strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Invalid punches list.' } });
    return;
  }
  const out = await ingestDevicePunches(parsed.data.punches, 'import');
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'dev_punches_imported',
    summary: `Developer: Imported ${out.inserted} attendance punches.`,
  });
  res.json({ ok: true, data: out });
});

devRouter.post('/rerun-migrations', async (req, res) => {
  await runMigrations();
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'dev_migrations',
    summary: 'Developer: Re-ran database migrations.',
  });
  res.json({ ok: true, data: { ok: true } });
});

devRouter.post('/resend-failed-emails', async (req, res) => {
  await db.run(`UPDATE messages SET status = 'queued', attempts = 0 WHERE channel = 'email' AND status = 'failed'`);
  const summary = await sendQueuedEmails(APP_CONFIG.emailJobBudgetSeconds);
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'dev_resend_failed',
    summary: `Developer: Resent failed emails (${summary.sent} sent).`,
  });
  res.json({ ok: true, data: summary });
});

devRouter.get('/export-json', async (req, res) => {
  const [users, members, fee_cycles, payments, payment_allocations, messages, daily_closes, daily_close_items, reports, activity_log, job_runs, attendance_logs] =
    await Promise.all([
      db.query('SELECT id, username, full_name, role, email, last_login_at, created_at FROM users'),
      db.query('SELECT * FROM members'),
      db.query('SELECT * FROM fee_cycles'),
      db.query('SELECT * FROM payments'),
      db.query('SELECT * FROM payment_allocations'),
      db.query('SELECT * FROM messages'),
      db.query('SELECT * FROM daily_closes'),
      db.query('SELECT * FROM daily_close_items'),
      db.query('SELECT id, kind, period_from, period_to, status, sent_to, sent_at, subject, created_at FROM reports'),
      db.query('SELECT * FROM activity_log ORDER BY created_at DESC LIMIT 1000'),
      db.query('SELECT * FROM job_runs'),
      db.query('SELECT * FROM attendance_logs'),
    ]);

  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'dev_export_json',
    summary: 'Developer: Downloaded full database JSON export.',
  });

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="ff-db-export-${today()}.json"`);
  res.send(
    JSON.stringify(
      {
        exported_at: new Date().toISOString(),
        users,
        members,
        fee_cycles,
        payments,
        payment_allocations,
        messages,
        daily_closes,
        daily_close_items,
        reports,
        activity_log,
        job_runs,
        attendance_logs,
      },
      null,
      2
    )
  );
});

devRouter.post('/reset-messages', async (req, res) => {
  const schema = z.object({ confirm: z.literal('RESET'), passcode: z.string().min(1) }).strict();
  const parsed = schema.safeParse(req.body);
  const expected = process.env.DEV_PASSCODE?.trim() ?? '';
  if (!parsed.success || !constantTimeEqual(parsed.data.passcode, expected)) {
    res.status(403).json({ ok: false, error: { code: 'CONFIRM_REQUIRED', message: 'Type RESET and re-enter passcode.' } });
    return;
  }

  await db.run('DELETE FROM messages');
  await db.run('DELETE FROM job_runs');
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'dev_reset_messages',
    summary: 'Developer: Reset all message history and job runs.',
  });
  res.json({ ok: true, data: { reset: true } });
});

devRouter.post('/reset-all', async (req, res) => {
  const schema = z.object({ confirm: z.literal('RESET'), passcode: z.string().min(1) }).strict();
  const parsed = schema.safeParse(req.body);
  const expected = process.env.DEV_PASSCODE?.trim() ?? '';
  if (!parsed.success || !constantTimeEqual(parsed.data.passcode, expected)) {
    res.status(403).json({ ok: false, error: { code: 'CONFIRM_REQUIRED', message: 'Type RESET and re-enter passcode.' } });
    return;
  }

  await seedDatabase(true);
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'dev_reset_all',
    summary: 'Developer: Reset database and re-seeded initial data.',
  });
  res.json({ ok: true, data: { reseeded: true } });
});
