import type { NextFunction, Request, Response } from 'express';
import { APP_CONFIG } from '../config.ts';
import { db } from '../db/adapter.ts';
import {
  signSessionJwt,
  verifyDevUnlockJwt,
  verifySessionJwt,
} from '../services/crypto.ts';

export interface AuthUser {
  id: string;
  username: string;
  full_name: string;
  role: 'owner' | 'manager';
  email: string | null;
  must_change_password: number;
  token_version: number;
  tour_done: number;
  active: number;
  last_login_at: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function can(_user: AuthUser, _action: string): boolean {
  // Both Owner and Manager have full access today; centralized here for future RBAC
  return _user.active === 1;
}

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function isHttpsRequest(req: Request): boolean {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

export async function setSessionCookie(req: Request, res: Response, user: AuthUser): Promise<void> {
  const jwt = await signSessionJwt({ sub: user.id, tv: user.token_version });
  const https = isHttpsRequest(req);
  const maxAge = APP_CONFIG.sessionTtlDays * 24 * 60 * 60;
  const parts = [
    `${APP_CONFIG.sessionCookieName}=${encodeURIComponent(jwt)}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
  ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${APP_CONFIG.sessionCookieName}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
  ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function setDevCookie(req: Request, res: Response, token: string): void {
  const https = isHttpsRequest(req);
  const maxAge = APP_CONFIG.devUnlockMinutes * 60;
  const parts = [
    `${APP_CONFIG.devCookieName}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
  ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearDevCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${APP_CONFIG.devCookieName}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
  ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function requireCsrfHeader(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  // Device endpoints use x-api-key, cron uses GET
  if (req.path.startsWith('/device/')) {
    next();
    return;
  }
  const clientHeader = req.headers['x-ff-client'];
  if (clientHeader !== 'portal') {
    res.status(403).json({
      ok: false,
      error: { code: 'CSRF_REQUIRED', message: 'Missing client security header.' },
    });
    return;
  }
  next();
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = req.cookies?.[APP_CONFIG.sessionCookieName];
  if (!token || typeof token !== 'string') {
    res.status(401).json({
      ok: false,
      error: { code: 'UNAUTHORIZED', message: 'Please sign in to continue.' },
    });
    return;
  }

  const payload = await verifySessionJwt(token);
  if (!payload) {
    res.status(401).json({
      ok: false,
      error: { code: 'UNAUTHORIZED', message: 'Your session expired. Please sign in again.' },
    });
    return;
  }

  const user = await db.queryOne<AuthUser>(
    `SELECT id, username, full_name, role, email, must_change_password, token_version, tour_done, active, last_login_at
     FROM users WHERE id = ?`,
    [payload.sub]
  );

  if (!user || user.active !== 1 || user.token_version !== payload.tv) {
    res.status(401).json({
      ok: false,
      error: { code: 'UNAUTHORIZED', message: 'Your session is no longer valid.' },
    });
    return;
  }

  req.user = user;
  // Sliding renewal
  await setSessionCookie(req, res, user);
  next();
}

export async function requireDevUnlock(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!process.env.DEV_PASSCODE?.trim()) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Not found.' } });
    return;
  }
  if (!req.user) {
    res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Please sign in.' } });
    return;
  }
  const token = req.cookies?.[APP_CONFIG.devCookieName];
  if (!token || typeof token !== 'string') {
    res.status(403).json({ ok: false, error: { code: 'DEV_LOCKED', message: 'Enter developer passcode.' } });
    return;
  }
  const valid = await verifyDevUnlockJwt(token, req.user.id);
  if (!valid) {
    res.status(403).json({ ok: false, error: { code: 'DEV_LOCKED', message: 'Developer session expired.' } });
    return;
  }
  next();
}
