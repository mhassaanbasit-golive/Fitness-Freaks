import { Router } from 'express';
import { requireAuth } from '../middleware/auth.ts';
import { today } from '../services/dates.ts';
import { getDashboardData } from '../services/fees.ts';
import { runCatchupIfNeeded } from '../services/scheduler.ts';

export const dashboardRouter = Router();

dashboardRouter.get('/today', requireAuth, async (_req, res) => {
  await runCatchupIfNeeded();
  const data = await getDashboardData(today());
  res.json({ ok: true, data });
});

dashboardRouter.get('/stats/revenue', requireAuth, async (req, res) => {
  const months = Math.min(24, Math.max(1, Number(req.query.months ?? 12)));
  const data = await getDashboardData(today());
  res.json({
    ok: true,
    data: {
      revenueByMonth: data.revenueByMonth.slice(-months),
      revenueByMethod: data.revenueByMethod,
    },
  });
});
