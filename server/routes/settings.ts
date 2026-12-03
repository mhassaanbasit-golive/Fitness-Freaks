import crypto from 'node:crypto';
import { Router } from 'express';
import { zipSync, strToU8 } from 'fflate';
import { z } from 'zod';
import { APP_CONFIG } from '../config.ts';
import { db } from '../db/adapter.ts';
import { requireAuth, setSessionCookie } from '../middleware/auth.ts';
import { logActivity } from '../services/audit.ts';
import { hashPassword } from '../services/crypto.ts';
import { formatShortDate, today } from '../services/dates.ts';
import { getMemberEnrichedList, type MemberRow } from '../services/fees.ts';
import { saveAppPasswordAndVerify, sendTestEmail } from '../services/mailer.ts';
import { buildCsv } from '../services/report.ts';
import { getAllSettings, setManySettings, type AppSettings } from '../services/settings.ts';
import { DEFAULT_TEMPLATES, renderEmailHtml, renderTemplateText } from '../services/templates.ts';

export const settingsRouter = Router();

settingsRouter.get('/', requireAuth, async (_req, res) => {
  const s = await getAllSettings();
  const team = await db.query<{
    id: string;
    username: string;
    full_name: string;
    role: string;
    email: string | null;
    last_login_at: string | null;
  }>(`SELECT id, username, full_name, role, email, last_login_at FROM users ORDER BY role DESC`);

  res.json({
    ok: true,
    data: {
      settings: {
        ...s,
        // Never expose key hash
        device_api_key_hash: undefined,
        has_device_api_key: Boolean(s.device_api_key_hash),
      },
      team,
      appVersion: APP_CONFIG.appVersion,
      buildDate: APP_CONFIG.buildDate,
    },
  });
});

settingsRouter.patch('/', requireAuth, async (req, res) => {
  const templateItemSchema = z.object({
    emailSubject: z.string().min(1).max(200),
    emailBody: z.string().min(1).max(3000),
    whatsappBody: z.string().min(1).max(1500),
  });

  const schema = z
    .object({
      gym_name: z.string().trim().min(2).max(100).optional(),
      gym_address: z.string().trim().min(2).max(200).optional(),
      gym_section: z.string().trim().min(1).max(80).optional(),
      gym_phone: z.string().trim().max(40).optional(),
      default_fee: z.number().int().min(0).max(500000).optional(),
      pre_due_days: z.number().int().min(1).max(7).optional(),
      overdue_start_days: z.number().int().min(1).max(7).optional(),
      due_day_nudge_enabled: z.boolean().optional(),
      messaging_enabled: z.boolean().optional(),
      email_enabled: z.boolean().optional(),
      daily_email_cap: z.number().int().min(1).max(2000).optional(),
      owner_report_emails: z.array(z.string().trim().email()).min(1).optional(),
      report_also_to_manager: z.boolean().optional(),
      weekly_report_enabled: z.boolean().optional(),
      logo_data: z.string().nullable().optional(),
      templates: z
        .object({
          pre_due: templateItemSchema,
          paid_confirmation: templateItemSchema,
          overdue_2_4: templateItemSchema,
          overdue_5_9: templateItemSchema,
          overdue_10_plus: templateItemSchema,
          due_today: templateItemSchema,
        })
        .optional(),
      reset_templates: z.boolean().optional(),
    })
    .strict();

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Invalid setting value.' },
    });
    return;
  }

  const patch: Partial<AppSettings> = { ...parsed.data };
  if (parsed.data.reset_templates) {
    patch.templates = DEFAULT_TEMPLATES;
  }
  delete (patch as { reset_templates?: boolean }).reset_templates;

  await setManySettings(patch, req.user!.full_name);
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'settings_updated',
    summary: `${req.user!.full_name} updated portal settings.`,
  });

  const updated = await getAllSettings();
  res.json({ ok: true, data: { settings: updated } });
});

settingsRouter.post('/templates/preview', requireAuth, async (req, res) => {
  const schema = z
    .object({
      templateKey: z.enum(['pre_due', 'paid_confirmation', 'overdue_2_4', 'overdue_5_9', 'overdue_10_plus', 'due_today']),
      emailSubject: z.string(),
      emailBody: z.string(),
      whatsappBody: z.string(),
      memberId: z.string().optional(),
    })
    .strict();

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Invalid preview data.' } });
    return;
  }

  const settings = await getAllSettings();
  const list = await getMemberEnrichedList(today());
  const chosen = (parsed.data.memberId ? list.find((m) => m.id === parsed.data.memberId) : list[0]) ?? null;

  const firstName = chosen ? chosen.full_name.split(/\s+/)[0] : 'Ali';
  const vars = {
    first_name: firstName,
    full_name: chosen?.full_name ?? 'Ali Raza',
    amount: (chosen ? Math.max(0, chosen.monthly_fee - chosen.discount) : settings.default_fee).toLocaleString('en-US'),
    balance: (chosen && chosen.derived.balance > 0 ? chosen.derived.balance : settings.default_fee).toLocaleString('en-US'),
    due_date: chosen?.derived.nextDueDate ? formatShortDate(chosen.derived.nextDueDate) : '8 Dec',
    days_late: chosen && chosen.derived.daysLate > 0 ? chosen.derived.daysLate : 5,
    next_due_date: '8 Jan',
    gym_name: settings.gym_name,
    gym_phone: settings.gym_phone || '',
    manager_name: 'Haroon',
    period: 'December',
  };

  const renderedSubject = renderTemplateText(parsed.data.emailSubject, vars);
  const renderedEmailBody = renderTemplateText(parsed.data.emailBody, vars);
  const renderedWhatsappBody = renderTemplateText(parsed.data.whatsappBody, vars);

  res.json({
    ok: true,
    data: {
      emailSubject: renderedSubject,
      emailBody: renderedEmailBody,
      whatsappBody: renderedWhatsappBody,
      emailHtml: renderEmailHtml({
        gymName: settings.gym_name,
        gymAddress: settings.gym_address,
        bodyText: renderedEmailBody,
      }),
    },
  });
});

settingsRouter.post('/app-password', requireAuth, async (req, res) => {
  const schema = z.object({ app_password: z.string().min(8, 'Paste the 16-letter App Password.') }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Invalid App Password.' },
    });
    return;
  }

  const out = await saveAppPasswordAndVerify(parsed.data.app_password, req.user!.full_name);
  if (!out.ok) {
    res.status(400).json({ ok: false, error: { code: 'SMTP_FAILED', message: out.error || 'Verification failed.' } });
    return;
  }

  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'email_app_password_saved',
    summary: `${req.user!.full_name} saved and verified a Gmail App Password.`,
  });
  res.json({ ok: true, data: { email_state: 'ok' } });
});

settingsRouter.post('/test-email', requireAuth, async (req, res) => {
  const settings = await getAllSettings();
  const target = req.user!.email || settings.owner_report_emails[0];
  if (!target) {
    res.status(400).json({
      ok: false,
      error: { code: 'NO_EMAIL', message: 'Add an email address on your profile or in Reports first.' },
    });
    return;
  }
  const out = await sendTestEmail(target);
  if (!out.ok) {
    res.status(400).json({
      ok: false,
      error: { code: out.authError ? 'NEEDS_APP_PASSWORD' : 'SEND_FAILED', message: out.error || 'Could not send test email.' },
    });
    return;
  }
  res.json({ ok: true, data: { sentTo: target } });
});

settingsRouter.patch('/team/me', requireAuth, async (req, res) => {
  const schema = z
    .object({
      full_name: z.string().trim().min(2).max(80).optional(),
      email: z.string().trim().email('Enter a valid email.').optional().or(z.literal('')).nullable(),
    })
    .strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Invalid profile data.' },
    });
    return;
  }

  const user = req.user!;
  const nextName = parsed.data.full_name ?? user.full_name;
  const nextEmail = parsed.data.email === undefined ? user.email : parsed.data.email?.trim() || null;

  await db.run(`UPDATE users SET full_name = ?, email = ? WHERE id = ?`, [nextName, nextEmail, user.id]);
  await logActivity({
    userId: user.id,
    userName: nextName,
    action: 'profile_updated',
    summary: `${nextName} updated their profile.`,
  });

  res.json({ ok: true, data: { full_name: nextName, email: nextEmail } });
});

settingsRouter.post('/team/:id/reset-password', requireAuth, async (req, res) => {
  const targetId = String(req.params.id);
  const target = await db.queryOne<{ id: string; full_name: string; token_version: number }>(
    `SELECT id, full_name, token_version FROM users WHERE id = ?`,
    [targetId]
  );
  if (!target) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'User not found.' } });
    return;
  }

  const tempPassword = crypto.randomBytes(6).toString('base64url').slice(0, 10);
  await db.run(
    `UPDATE users SET password_hash = ?, must_change_password = 1, token_version = ? WHERE id = ?`,
    [hashPassword(tempPassword), target.token_version + 1, target.id]
  );

  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'password_reset_for_other',
    entityType: 'user',
    entityId: target.id,
    summary: `${req.user!.full_name} reset the password for ${target.full_name}.`,
  });

  res.json({ ok: true, data: { temporaryPassword: tempPassword, userName: target.full_name } });
});

settingsRouter.post('/signout-others', requireAuth, async (req, res) => {
  const user = req.user!;
  const newVersion = user.token_version + 1;
  await db.run(`UPDATE users SET token_version = ? WHERE id = ?`, [newVersion, user.id]);
  const updated = { ...user, token_version: newVersion };
  await setSessionCookie(req, res, updated);
  await logActivity({
    userId: user.id,
    userName: user.full_name,
    action: 'signout_others',
    summary: `${user.full_name} signed out all other devices.`,
  });
  res.json({ ok: true, data: { signedOutOthers: true } });
});

settingsRouter.post('/remove-test-members', requireAuth, async (req, res) => {
  const schema = z.object({ confirm: z.literal('REMOVE') }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'CONFIRM_REQUIRED', message: 'Type REMOVE to confirm removing test members.' },
    });
    return;
  }

  const removedCount = await db.tx(async (tx) => {
    const testMembers = await tx.query<{ id: string }>(`SELECT id FROM members WHERE is_test = 1`);
    for (const m of testMembers) {
      const payIds = await tx.query<{ id: string }>(`SELECT id FROM payments WHERE member_id = ?`, [m.id]);
      for (const p of payIds) {
        await tx.run(`DELETE FROM payment_allocations WHERE payment_id = ?`, [p.id]);
      }
      await tx.run(`DELETE FROM payments WHERE member_id = ?`, [m.id]);
      await tx.run(`DELETE FROM fee_cycles WHERE member_id = ?`, [m.id]);
      await tx.run(`DELETE FROM messages WHERE member_id = ?`, [m.id]);
      await tx.run(`DELETE FROM daily_close_items WHERE member_id = ?`, [m.id]);
      await tx.run(`DELETE FROM attendance_logs WHERE member_id = ?`, [m.id]);
      await tx.run(`DELETE FROM members WHERE id = ?`, [m.id]);
    }

    await logActivity(
      {
        userId: req.user!.id,
        userName: req.user!.full_name,
        action: 'test_members_removed',
        summary: `${req.user!.full_name} removed ${testMembers.length} test members.`,
      },
      tx
    );

    return testMembers.length;
  });

  res.json({ ok: true, data: { removed: removedCount } });
});

export const teamRouter = Router();

teamRouter.get('/', requireAuth, async (_req, res) => {
  const team = await db.query<{
    id: string;
    username: string;
    full_name: string;
    role: string;
    email: string | null;
    last_login_at: string | null;
  }>(`SELECT id, username, full_name, role, email, last_login_at FROM users ORDER BY role DESC`);
  res.json({ ok: true, data: { team } });
});

teamRouter.patch('/me', requireAuth, async (req, res) => {
  const schema = z
    .object({
      full_name: z.string().trim().min(2).max(80).optional(),
      email: z.string().trim().email('Enter a valid email.').optional().or(z.literal('')).nullable(),
    })
    .strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Invalid profile data.' },
    });
    return;
  }

  const user = req.user!;
  const nextName = parsed.data.full_name ?? user.full_name;
  const nextEmail = parsed.data.email === undefined ? user.email : parsed.data.email?.trim() || null;

  await db.run(`UPDATE users SET full_name = ?, email = ? WHERE id = ?`, [nextName, nextEmail, user.id]);
  await logActivity({
    userId: user.id,
    userName: nextName,
    action: 'profile_updated',
    summary: `${nextName} updated their profile.`,
  });

  res.json({ ok: true, data: { full_name: nextName, email: nextEmail } });
});

teamRouter.post('/:id/reset-password', requireAuth, async (req, res) => {
  const targetId = String(req.params.id);
  const target = await db.queryOne<{ id: string; full_name: string; token_version: number }>(
    `SELECT id, full_name, token_version FROM users WHERE id = ?`,
    [targetId]
  );
  if (!target) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'User not found.' } });
    return;
  }

  const tempPassword = crypto.randomBytes(6).toString('base64url').slice(0, 10);
  await db.run(
    `UPDATE users SET password_hash = ?, must_change_password = 1, token_version = ? WHERE id = ?`,
    [hashPassword(tempPassword), target.token_version + 1, target.id]
  );

  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'password_reset_for_other',
    entityType: 'user',
    entityId: target.id,
    summary: `${req.user!.full_name} reset the password for ${target.full_name}.`,
  });

  res.json({ ok: true, data: { temporaryPassword: tempPassword, userName: target.full_name } });
});

export async function handleBackupZip(req: import('express').Request, res: import('express').Response) {
  const dateStr = today();
  const [members, cycles, payments, messages, activity, settings] = await Promise.all([
    db.query<MemberRow>('SELECT * FROM members ORDER BY member_code ASC'),
    db.query<Record<string, unknown>>('SELECT * FROM fee_cycles ORDER BY due_date ASC'),
    db.query<Record<string, unknown>>('SELECT * FROM payments ORDER BY paid_on ASC'),
    db.query<Record<string, unknown>>('SELECT * FROM messages ORDER BY created_at ASC'),
    db.query<Record<string, unknown>>('SELECT * FROM activity_log ORDER BY created_at DESC LIMIT 5000'),
    getAllSettings(),
  ]);

  const files: Record<string, Uint8Array> = {};

  files[`members-${dateStr}.csv`] = strToU8(
    buildCsv(
      ['id', 'member_code', 'full_name', 'phone', 'email', 'join_date', 'anchor_day', 'status', 'monthly_fee', 'discount', 'is_test', 'notes'],
      members.map((m) => [m.id, m.member_code, m.full_name, m.phone ?? '', m.email ?? '', m.join_date, m.anchor_day, m.status, m.monthly_fee, m.discount, m.is_test, m.notes ?? ''])
    )
  );

  files[`fee_cycles-${dateStr}.csv`] = strToU8(
    buildCsv(
      ['id', 'member_id', 'due_date', 'amount_due', 'amount_paid', 'status', 'paid_on'],
      cycles.map((c) => [c.id, c.member_id, c.due_date, c.amount_due, c.amount_paid, c.status, c.paid_on ?? ''])
    )
  );

  files[`payments-${dateStr}.csv`] = strToU8(
    buildCsv(
      ['id', 'member_id', 'amount', 'method', 'paid_on', 'note', 'recorded_by', 'is_historical', 'voided', 'void_reason'],
      payments.map((p) => [p.id, p.member_id, p.amount, p.method, p.paid_on, p.note ?? '', p.recorded_by, p.is_historical, p.voided, p.void_reason ?? ''])
    )
  );

  files[`messages-${dateStr}.csv`] = strToU8(
    buildCsv(
      ['id', 'member_id', 'type', 'channel', 'planned_for', 'status', 'to_address', 'sent_at', 'sent_by', 'error'],
      messages.map((m) => [m.id, m.member_id, m.type, m.channel, m.planned_for, m.status, m.to_address ?? '', m.sent_at ?? '', m.sent_by ?? '', m.error ?? ''])
    )
  );

  files[`activity_log-${dateStr}.csv`] = strToU8(
    buildCsv(
      ['id', 'user_name', 'action', 'summary', 'created_at'],
      activity.map((a) => [a.id, a.user_name ?? '', a.action, a.summary, a.created_at])
    )
  );

  const safeSettings = { ...settings, device_api_key_hash: undefined };
  files[`settings-${dateStr}.json`] = strToU8(JSON.stringify(safeSettings, null, 2));

  for (const m of members) {
    if (!m.photo_data) continue;
    const match = m.photo_data.match(/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (match) {
      files[`photos/${m.member_code}.jpg`] = new Uint8Array(Buffer.from(match[1], 'base64'));
    }
  }

  const zipped = zipSync(files, { level: 6 });
  await logActivity({
    userId: req.user!.id,
    userName: req.user!.full_name,
    action: 'backup_downloaded',
    summary: `${req.user!.full_name} downloaded full backup ZIP.`,
  });

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="fitness-freaks-backup-${dateStr}.zip"`);
  res.send(Buffer.from(zipped));
}

settingsRouter.get('/backup.zip', requireAuth, handleBackupZip);
