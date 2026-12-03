import { Router } from 'express';
import { constantTimeEqual, getCronSecret } from '../services/crypto.ts';
import { mostRecentSunday, today } from '../services/dates.ts';
import { planAndRunDailyJob } from '../services/messaging.ts';
import { generateWeeklyReport } from '../services/report.ts';

export const cronRouter = Router();

function verifyCronAuth(authHeader: string | undefined): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const expected = getCronSecret();
  if (!token || !expected) return false;
  return constantTimeEqual(token, expected);
}

cronRouter.get('/daily', async (req, res) => {
  if (!verifyCronAuth(req.headers.authorization)) {
    res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Invalid cron secret.' } });
    return;
  }
  const result = await planAndRunDailyJob(today(), 'cron');
  res.json({ ok: true, data: result });
});

cronRouter.get('/weekly', async (req, res) => {
  if (!verifyCronAuth(req.headers.authorization)) {
    res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Invalid cron secret.' } });
    return;
  }
  const result = await generateWeeklyReport({ periodTo: mostRecentSunday(today()), trigger: 'cron' });
  res.json({ ok: true, data: result });
});
