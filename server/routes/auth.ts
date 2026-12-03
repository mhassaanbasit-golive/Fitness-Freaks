import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { APP_CONFIG } from '../config.ts';
import { db } from '../db/adapter.ts';
import {
  clearSessionCookie,
  getClientIp,
  requireAuth,
  setSessionCookie,
  type AuthUser,
} from '../middleware/auth.ts';
import { logActivity } from '../services/audit.ts';
import { constantTimeEqual, hashPassword, verifyPassword } from '../services/crypto.ts';

export const authRouter = Router();

const loginSchema = z
  .object({
    username: z.string().trim().min(1, 'Enter your username.'),
    password: z.string().min(1, 'Enter your password.'),
  })
  .strict();

const setupSchema = z
  .object({
    setupToken: z.string().optional(),
    ownerPassword: z.string().min(8, 'Owner password must be at least 8 characters.'),
    managerPassword: z.string().min(8, 'Manager password must be at least 8 characters.'),
  })
  .strict();

const changePasswordSchema = z
  .object({
    currentPassword: z.string().optional(),
    newPassword: z.string().min(8, 'Password must be at least 8 characters.'),
  })
  .strict();

async function checkRateLimit(key: string): Promise<{ locked: boolean; minutesLeft: number }> {
  const cutoff = new Date(Date.now() - APP_CONFIG.loginWindowMinutes * 60 * 1000).toISOString();
  const rows = await db.query<{ success: number; attempted_at: string }>(
    `SELECT success, attempted_at FROM login_attempts WHERE key = ? AND attempted_at >= ? ORDER BY attempted_at DESC`,
    [key, cutoff]
  );

  let consecutiveFailures = 0;
  let newestFailureMs = 0;
  for (const r of rows) {
    if (r.success === 1) break;
    consecutiveFailures += 1;
    if (consecutiveFailures === 1) {
      newestFailureMs = new Date(r.attempted_at).getTime();
    }
  }

  if (consecutiveFailures >= APP_CONFIG.loginMaxAttempts) {
    const unlockAt = newestFailureMs + APP_CONFIG.loginLockMinutes * 60 * 1000;
    const msLeft = unlockAt - Date.now();
    if (msLeft > 0) {
      return { locked: true, minutesLeft: Math.max(1, Math.ceil(msLeft / 60_000)) };
    }
  }
  return { locked: false, minutesLeft: 0 };
}

authRouter.get('/setup-status', async (_req, res) => {
  const unconfigured = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE password_hash IS NULL`
  );
  const setupRequired = unconfigured.length > 0;
  const tokenRequired = setupRequired && Boolean(process.env.SETUP_TOKEN?.trim());
  res.json({
    ok: true,
    data: { setupRequired, tokenRequired },
  });
});

authRouter.post('/setup', async (req, res) => {
  const unconfigured = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE password_hash IS NULL`
  );
  if (unconfigured.length === 0) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Setup is already complete.' } });
    return;
  }

  const parsed = setupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Invalid input.' },
    });
    return;
  }

  const envToken = process.env.SETUP_TOKEN?.trim();
  if (envToken) {
    const provided = (parsed.data.setupToken ?? '').trim();
    if (!provided || !constantTimeEqual(provided, envToken)) {
      res.status(403).json({
        ok: false,
        error: { code: 'INVALID_TOKEN', message: 'The setup token does not match.' },
      });
      return;
    }
  }

  const ownerHash = hashPassword(parsed.data.ownerPassword);
  const managerHash = hashPassword(parsed.data.managerPassword);

  await db.tx(async (tx) => {
    await tx.run(
      `UPDATE users SET password_hash = ?, must_change_password = 0 WHERE username = 'mohsin' AND password_hash IS NULL`,
      [ownerHash]
    );
    await tx.run(
      `UPDATE users SET password_hash = ?, must_change_password = 0 WHERE username = 'haroon' AND password_hash IS NULL`,
      [managerHash]
    );
    await logActivity(
      {
        userName: 'System',
        action: 'initial_setup',
        summary: 'Initial passwords were set on first-run setup.',
      },
      tx
    );
  });

  res.json({ ok: true, data: { done: true } });
});

authRouter.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Invalid login details.' },
    });
    return;
  }

  const username = parsed.data.username.toLowerCase();
  const ip = getClientIp(req);
  const rateKey = `${username}:${ip}`;

  const rate = await checkRateLimit(rateKey);
  if (rate.locked) {
    res.status(429).json({
      ok: false,
      error: {
        code: 'RATE_LIMITED',
        message: `Too many tries. Try again in ${rate.minutesLeft} ${rate.minutesLeft === 1 ? 'minute' : 'minutes'}.`,
      },
    });
    return;
  }

  const userRow = await db.queryOne<AuthUser & { password_hash: string | null }>(
    `SELECT * FROM users WHERE LOWER(username) = ?`,
    [username]
  );

  if (!userRow || userRow.active !== 1 || !verifyPassword(parsed.data.password, userRow.password_hash)) {
    await db.run(
      `INSERT INTO login_attempts (id, key, success, attempted_at) VALUES (?, ?, 0, ?)`,
      [crypto.randomUUID(), rateKey, new Date().toISOString()]
    );
    await logActivity({
      userId: userRow?.id ?? null,
      userName: userRow?.full_name ?? username,
      action: 'login_failed',
      summary: `Failed sign-in attempt for ${username}.`,
    });
    res.status(401).json({
      ok: false,
      error: { code: 'INVALID_CREDENTIALS', message: 'Wrong username or password.' },
    });
    return;
  }

  const nowIso = new Date().toISOString();
  await db.run(
    `INSERT INTO login_attempts (id, key, success, attempted_at) VALUES (?, ?, 1, ?)`,
    [crypto.randomUUID(), rateKey, nowIso]
  );
  await db.run(`UPDATE users SET last_login_at = ? WHERE id = ?`, [nowIso, userRow.id]);

  const user: AuthUser = {
    id: userRow.id,
    username: userRow.username,
    full_name: userRow.full_name,
    role: userRow.role,
    email: userRow.email,
    must_change_password: userRow.must_change_password,
    token_version: userRow.token_version,
    tour_done: userRow.tour_done,
    active: userRow.active,
    last_login_at: nowIso,
  };

  await setSessionCookie(req, res, user);
  await logActivity({
    userId: user.id,
    userName: user.full_name,
    action: 'login',
    summary: `${user.full_name} signed in.`,
  });

  res.json({ ok: true, data: { user } });
});

authRouter.post('/logout', requireAuth, async (req, res) => {
  const user = req.user!;
  clearSessionCookie(req, res);
  await logActivity({
    userId: user.id,
    userName: user.full_name,
    action: 'logout',
    summary: `${user.full_name} signed out.`,
  });
  res.json({ ok: true, data: { loggedOut: true } });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  res.json({ ok: true, data: { user: req.user } });
});

authRouter.post('/change-password', requireAuth, async (req, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Invalid password.' },
    });
    return;
  }

  const user = req.user!;
  const row = await db.queryOne<{ password_hash: string | null; must_change_password: number }>(
    `SELECT password_hash, must_change_password FROM users WHERE id = ?`,
    [user.id]
  );

  // If user is NOT in forced first-login password change, require currentPassword
  if (row && row.must_change_password !== 1) {
    if (!parsed.data.currentPassword || !verifyPassword(parsed.data.currentPassword, row.password_hash)) {
      res.status(400).json({
        ok: false,
        error: { code: 'WRONG_PASSWORD', message: 'Your current password is incorrect.' },
      });
      return;
    }
  }

  const newHash = hashPassword(parsed.data.newPassword);
  const newVersion = user.token_version + 1;
  await db.run(
    `UPDATE users SET password_hash = ?, must_change_password = 0, token_version = ? WHERE id = ?`,
    [newHash, newVersion, user.id]
  );

  const updatedUser: AuthUser = {
    ...user,
    must_change_password: 0,
    token_version: newVersion,
  };
  await setSessionCookie(req, res, updatedUser);

  await logActivity({
    userId: user.id,
    userName: user.full_name,
    action: 'password_changed',
    summary: `${user.full_name} updated their password.`,
  });

  res.json({ ok: true, data: { user: updatedUser } });
});

authRouter.post('/tour-done', requireAuth, async (req, res) => {
  const user = req.user!;
  await db.run(`UPDATE users SET tour_done = 1 WHERE id = ?`, [user.id]);
  res.json({ ok: true, data: { tour_done: 1 } });
});
