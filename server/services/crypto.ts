import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { APP_CONFIG } from '../config.ts';

let ephemeralSessionSecret: string | null = null;
let ephemeralCronSecret: string | null = null;

export function validateRuntimeSecrets(): void {
  const isProd = process.env.NODE_ENV === 'production';
  if (!process.env.SESSION_SECRET?.trim()) {
    if (isProd) {
      throw new Error('Missing required environment variable: SESSION_SECRET');
    }
    if (!ephemeralSessionSecret) {
      ephemeralSessionSecret = crypto.randomBytes(32).toString('hex');
      console.warn('[security] SESSION_SECRET missing in dev; using ephemeral in-memory secret.');
    }
  }
  if (!process.env.CRON_SECRET?.trim()) {
    if (isProd) {
      throw new Error('Missing required environment variable: CRON_SECRET');
    }
    if (!ephemeralCronSecret) {
      ephemeralCronSecret = crypto.randomBytes(32).toString('hex');
      console.warn('[security] CRON_SECRET missing in dev; using ephemeral in-memory secret.');
    }
  }
}

export function getSessionSecret(): string {
  const env = process.env.SESSION_SECRET?.trim();
  if (env) return env;
  validateRuntimeSecrets();
  return ephemeralSessionSecret!;
}

export function getCronSecret(): string {
  const env = process.env.CRON_SECRET?.trim();
  if (env) return env;
  validateRuntimeSecrets();
  return ephemeralCronSecret!;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function getAesKey(): Buffer {
  return crypto.scryptSync(getSessionSecret(), 'ff-portal-aes-salt-v1', 32);
}

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const key = getAesKey();
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 3) throw new Error('Invalid encrypted secret format');
  const [ivHex, tagHex, dataHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const data = Buffer.from(dataHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getAesKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export interface SessionJwtPayload {
  sub: string;
  tv: number;
}

export async function signSessionJwt(payload: SessionJwtPayload): Promise<string> {
  const secret = new TextEncoder().encode(getSessionSecret());
  return await new SignJWT({ tv: payload.tv })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${APP_CONFIG.sessionTtlDays}d`)
    .sign(secret);
}

export async function verifySessionJwt(token: string): Promise<SessionJwtPayload | null> {
  try {
    const secret = new TextEncoder().encode(getSessionSecret());
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    if (typeof payload.sub !== 'string' || typeof payload.tv !== 'number') return null;
    return { sub: payload.sub, tv: payload.tv };
  } catch {
    return null;
  }
}

export async function signDevUnlockJwt(userId: string): Promise<string> {
  const secret = new TextEncoder().encode(getSessionSecret());
  return await new SignJWT({ dev: true })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${APP_CONFIG.devUnlockMinutes}m`)
    .sign(secret);
}

export async function verifyDevUnlockJwt(token: string, expectedUserId: string): Promise<boolean> {
  try {
    const secret = new TextEncoder().encode(getSessionSecret());
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    return payload.sub === expectedUserId && payload.dev === true;
  } catch {
    return false;
  }
}
