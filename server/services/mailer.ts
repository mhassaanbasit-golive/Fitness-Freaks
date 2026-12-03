import nodemailer, { type Transporter } from 'nodemailer';
import type Mail from 'nodemailer/lib/mailer';
import { APP_CONFIG } from '../config.ts';
import { db } from '../db/adapter.ts';
import { decryptSecret, encryptSecret } from './crypto.ts';
import { today } from './dates.ts';
import { maskEmail } from './phone.ts';
import { getAllSettings, setSetting } from './settings.ts';

let cachedTransport: Transporter | null = null;
let cachedAuthKey = '';

async function resolveSmtpPass(): Promise<string | null> {
  const secretRow = await db.queryOne<{ value_encrypted: string }>(
    `SELECT value_encrypted FROM secrets WHERE key = 'smtp_app_password'`
  );
  if (secretRow?.value_encrypted) {
    try {
      const decrypted = decryptSecret(secretRow.value_encrypted);
      if (decrypted.trim()) return decrypted.trim();
    } catch {
      // fall back to env var if decryption fails
    }
  }
  const envPass = process.env.SMTP_PASS?.trim();
  return envPass || null;
}

export async function hasSmtpConfigured(): Promise<boolean> {
  return (await resolveSmtpPass()) !== null;
}

async function getTransport(): Promise<{ transport: Transporter; user: string; fromName: string } | null> {
  const user = process.env.SMTP_USER?.trim() || APP_CONFIG.gymInboxEmail;
  const pass = await resolveSmtpPass();
  if (!pass) return null;

  const fromName = process.env.SMTP_FROM_NAME?.trim() || 'Fitness Freaks';
  const authKey = `${user}:${pass.length}:${pass.slice(0, 2)}`;

  if (!cachedTransport || cachedAuthKey !== authKey) {
    cachedTransport = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      pool: false,
      auth: { user, pass },
    });
    cachedAuthKey = authKey;
  }

  return { transport: cachedTransport, user, fromName };
}

export function isGmailAuthError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const code = typeof err === 'object' && err !== null && 'responseCode' in err ? Number((err as { responseCode?: number }).responseCode) : 0;
  return (
    code === 534 ||
    code === 535 ||
    /534|535|Application-specific password|Username and Password not accepted|Invalid login|EAUTH/i.test(msg)
  );
}

function sanitizeMailerError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (isGmailAuthError(err)) {
    return 'Gmail needs an App Password before it can send.';
  }
  return msg.slice(0, 240);
}

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: Mail.Attachment[];
}

export interface SendEmailResult {
  ok: boolean;
  authError: boolean;
  error?: string;
}

export async function sendSingleEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const cfg = await getTransport();
  if (!cfg) {
    await setSetting('email_state', 'needs_app_password', 'system');
    return { ok: false, authError: true, error: 'Gmail password is not configured on the server.' };
  }

  try {
    await cfg.transport.sendMail({
      from: `"${cfg.fromName}" <${cfg.user}>`,
      replyTo: APP_CONFIG.gymInboxEmail,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
      attachments: input.attachments,
    });
    await setSetting('email_state', 'ok', 'system');
    return { ok: true, authError: false };
  } catch (err) {
    const authError = isGmailAuthError(err);
    await setSetting('email_state', authError ? 'needs_app_password' : 'error', 'system');
    const cleanErr = sanitizeMailerError(err);
    console.error(`[mailer] Send failed to ${maskEmail(input.to)}: ${cleanErr}`);
    return { ok: false, authError, error: cleanErr };
  }
}

export async function saveAppPasswordAndVerify(appPassword: string, userName: string): Promise<{ ok: boolean; error?: string }> {
  const cleaned = appPassword.replace(/\s+/g, '');
  if (cleaned.length < 8) {
    return { ok: false, error: 'Please paste the 16-character App Password from Google.' };
  }

  const encrypted = encryptSecret(cleaned);
  await db.run(
    `INSERT INTO secrets (key, value_encrypted, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value_encrypted = excluded.value_encrypted, updated_at = excluded.updated_at`,
    ['smtp_app_password', encrypted, new Date().toISOString()]
  );
  cachedTransport = null;

  const cfg = await getTransport();
  if (!cfg) {
    return { ok: false, error: 'Could not initialize mail transport.' };
  }

  try {
    await cfg.transport.verify();
    await setSetting('email_state', 'ok', userName);
    sendDueScheduledEmails().catch(() => undefined);
    return { ok: true };
  } catch (err) {
    const authError = isGmailAuthError(err);
    await setSetting('email_state', authError ? 'needs_app_password' : 'error', userName);
    return { ok: false, error: sanitizeMailerError(err) };
  }
}

export async function sendTestEmail(toAddress: string): Promise<SendEmailResult> {
  const settings = await getAllSettings();
  const body = `Hi,\nThis is a test email from ${settings.gym_name} Portal.\nIf you can read this, outgoing emails are working properly.\nTeam ${settings.gym_name}`;
  const html = `<div style="background:#050505;padding:24px;color:#F4F4F0;font-family:sans-serif;"><div style="max-width:520px;margin:0 auto;background:#121212;border:1px solid #242424;border-radius:16px;padding:28px;"><div style="height:4px;background:linear-gradient(90deg,#FF8A1F,#FF5A1F,#E6FF3F);margin-bottom:20px;border-radius:2px;"></div><h2 style="margin:0 0 12px 0;">Fitness Freaks</h2><p style="margin:0;line-height:1.6;color:#F4F4F0;">This is a test email from the Fitness Freaks management portal. Outgoing email is connected.</p></div></div>`;
  return sendSingleEmail({
    to: toAddress,
    subject: 'Fitness Freaks portal: test email',
    text: body,
    html,
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface SendQueuedSummary {
  sent: number;
  failed: number;
  remainingQueued: number;
  stoppedReason: 'done' | 'budget' | 'cap' | 'auth_error' | 'disabled';
}

export async function sendQueuedEmails(
  limitSeconds: number = APP_CONFIG.emailJobBudgetSeconds
): Promise<SendQueuedSummary> {
  const settings = await getAllSettings();
  if (!settings.email_enabled) {
    return { sent: 0, failed: 0, remainingQueued: 0, stoppedReason: 'disabled' };
  }

  const todayStr = today();
  const sentTodayRow = await db.queryOne<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM messages WHERE channel = 'email' AND status = 'sent' AND planned_for = ?`,
    [todayStr]
  );
  let sentTodayCount = Number(sentTodayRow?.cnt ?? 0);

  if (sentTodayCount >= settings.daily_email_cap) {
    const rem = await db.queryOne<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM messages WHERE channel = 'email' AND status = 'queued'`
    );
    return {
      sent: 0,
      failed: 0,
      remainingQueued: Number(rem?.cnt ?? 0),
      stoppedReason: 'cap',
    };
  }

  const nowIso = new Date().toISOString();
  const rows = await db.query<{
    id: string;
    to_address: string | null;
    subject: string | null;
    body: string;
    html: string | null;
    attempts: number;
  }>(
    `SELECT id, to_address, subject, body, html, attempts
     FROM messages
     WHERE channel = 'email'
       AND (status = 'queued' OR (status = 'failed' AND attempts < 3))
       AND (scheduled_at IS NULL OR scheduled_at <= ?)
     ORDER BY planned_for ASC, created_at ASC`,
    [nowIso]
  );

  const deadline = Date.now() + limitSeconds * 1000;
  let sent = 0;
  let failed = 0;
  let stoppedReason: SendQueuedSummary['stoppedReason'] = 'done';

  for (let i = 0; i < rows.length; i++) {
    if (Date.now() >= deadline) {
      stoppedReason = 'budget';
      break;
    }
    if (sentTodayCount >= settings.daily_email_cap) {
      stoppedReason = 'cap';
      break;
    }

    const row = rows[i];
    if (!row.to_address) {
      await db.run(
        `UPDATE messages SET status = 'skipped', error = 'No email address' WHERE id = ?`,
        [row.id]
      );
      continue;
    }

    const res = await sendSingleEmail({
      to: row.to_address,
      subject: row.subject || 'Fitness Freaks',
      text: row.body,
      html: row.html || row.body,
    });

    if (res.ok) {
      sent += 1;
      sentTodayCount += 1;
      await db.run(
        `UPDATE messages SET status = 'sent', sent_at = ?, sent_by = 'system', error = NULL, attempts = attempts + 1 WHERE id = ?`,
        [new Date().toISOString(), row.id]
      );
    } else {
      failed += 1;
      if (res.authError) {
        await db.run(
          `UPDATE messages SET status = 'queued', error = ?, attempts = attempts + 1 WHERE id = ?`,
          [res.error ?? 'Gmail App Password needed', row.id]
        );
        stoppedReason = 'auth_error';
        break;
      }
      await db.run(
        `UPDATE messages SET status = 'failed', error = ?, attempts = attempts + 1 WHERE id = ?`,
        [res.error ?? 'Failed to send', row.id]
      );
    }

    if (i < rows.length - 1 && Date.now() + APP_CONFIG.emailSendDelayMs < deadline) {
      await sleep(APP_CONFIG.emailSendDelayMs);
    }
  }

  const remRow = await db.queryOne<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM messages WHERE channel = 'email' AND status = 'queued'`
  );

  return {
    sent,
    failed,
    remainingQueued: Number(remRow?.cnt ?? 0),
    stoppedReason,
  };
}

export async function sendDueScheduledEmails(): Promise<SendQueuedSummary> {
  if (!(await hasSmtpConfigured())) {
    return { sent: 0, failed: 0, remainingQueued: 0, stoppedReason: 'auth_error' };
  }
  const nowIso = new Date().toISOString();
  const due = await db.queryOne<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM messages
     WHERE channel = 'email' AND status = 'queued' AND scheduled_at IS NOT NULL AND scheduled_at <= ?`,
    [nowIso]
  );
  if (Number(due?.cnt ?? 0) === 0) {
    return { sent: 0, failed: 0, remainingQueued: 0, stoppedReason: 'done' };
  }
  return sendQueuedEmails(APP_CONFIG.emailJobBudgetSeconds);
}

export async function sendMessageRowNow(messageId: string): Promise<{ ok: boolean; error?: string }> {
  const row = await db.queryOne<{
    id: string;
    channel: string;
    to_address: string | null;
    subject: string | null;
    body: string;
    html: string | null;
  }>('SELECT id, channel, to_address, subject, body, html FROM messages WHERE id = ?', [messageId]);

  if (!row) return { ok: false, error: 'Message not found.' };
  if (row.channel !== 'email') return { ok: false, error: 'Not an email message.' };
  if (!row.to_address) {
    await db.run(`UPDATE messages SET status = 'skipped', error = 'No email address' WHERE id = ?`, [row.id]);
    return { ok: false, error: 'Member has no email address.' };
  }

  const res = await sendSingleEmail({
    to: row.to_address,
    subject: row.subject || 'Fitness Freaks',
    text: row.body,
    html: row.html || row.body,
  });

  if (res.ok) {
    await db.run(
      `UPDATE messages SET status = 'sent', sent_at = ?, sent_by = 'system', error = NULL, attempts = attempts + 1 WHERE id = ?`,
      [new Date().toISOString(), row.id]
    );
    return { ok: true };
  }

  await db.run(
    `UPDATE messages SET status = 'failed', error = ?, attempts = attempts + 1 WHERE id = ?`,
    [res.error ?? 'Send failed', row.id]
  );
  return { ok: false, error: res.error };
}
