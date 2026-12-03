import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { APP_CONFIG } from '../config.ts';
import { requireAuth } from '../middleware/auth.ts';
import {
  computeDeviceSync,
  getAttendanceOverview,
  getMemberAttendanceStats,
  ingestDevicePunches,
  recordManualCheckIn,
} from '../services/attendance.ts';
import { constantTimeEqual, sha256Hex } from '../services/crypto.ts';
import { isValidYMD, today } from '../services/dates.ts';
import { getAllSettings } from '../services/settings.ts';

export const deviceRouter = Router();

async function requireFeatureAttendanceAndKey(req: Request, res: Response, next: NextFunction): Promise<void> {
  const settings = await getAllSettings();
  if (!settings.feature_attendance) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Not found.' } });
    return;
  }
  const key = req.headers['x-api-key'];
  if (typeof key !== 'string' || !key || !settings.device_api_key_hash) {
    res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Invalid device key.' } });
    return;
  }
  if (!constantTimeEqual(sha256Hex(key), settings.device_api_key_hash)) {
    res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Invalid device key.' } });
    return;
  }
  next();
}

deviceRouter.post('/punches', requireFeatureAttendanceAndKey, async (req, res) => {
  const schema = z
    .object({
      punches: z
        .array(
          z.object({
            device_user_id: z.string().trim().min(1),
            timestamp: z.string().trim().min(1),
          })
        )
        .max(APP_CONFIG.maxDevicePunchesBatch),
    })
    .strict();

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Invalid punch batch.' } });
    return;
  }

  const out = await ingestDevicePunches(parsed.data.punches, 'device');
  res.json({ ok: true, data: out });
});

deviceRouter.get('/sync', requireFeatureAttendanceAndKey, async (_req, res) => {
  const data = await computeDeviceSync();
  res.json({ ok: true, data });
});

export const attendanceRouter = Router();

attendanceRouter.use(requireAuth, async (_req, res, next) => {
  const settings = await getAllSettings();
  if (!settings.feature_attendance) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Not found.' } });
    return;
  }
  next();
});

attendanceRouter.get('/', async (req, res) => {
  const dateStr = typeof req.query.date === 'string' && isValidYMD(req.query.date) ? req.query.date : today();
  const data = await getAttendanceOverview(dateStr);
  res.json({ ok: true, data });
});

attendanceRouter.get('/member/:id', async (req, res) => {
  const data = await getMemberAttendanceStats(String(req.params.id), today());
  res.json({ ok: true, data });
});

attendanceRouter.post('/checkin', async (req, res) => {
  const schema = z.object({ member_id: z.string().min(1) }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: 'Member required.' } });
    return;
  }
  await recordManualCheckIn(parsed.data.member_id, req.user!.id, req.user!.full_name);
  res.json({ ok: true, data: { checkedIn: true } });
});
