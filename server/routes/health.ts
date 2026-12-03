import { Router } from 'express';
import { db } from '../db/adapter.ts';
import { getAllSettings } from '../services/settings.ts';

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  try {
    const [memberRow, lastDaily, settings] = await Promise.all([
      db.queryOne<{ cnt: number | string }>('SELECT COUNT(*) AS cnt FROM members'),
      db.queryOne<{ run_date: string; status: string; finished_at: string | null }>(
        `SELECT run_date, status, finished_at FROM job_runs WHERE job = 'daily' ORDER BY run_date DESC LIMIT 1`
      ),
      getAllSettings(),
    ]);

    res.json({
      ok: true,
      data: {
        status: 'ok',
        database: db.dialect,
        members: Number(memberRow?.cnt ?? 0),
        last_daily_run: lastDaily ?? null,
        email_state: settings.email_state,
      },
    });
  } catch (err) {
    console.error('[health] Error:', err instanceof Error ? err.message : String(err));
    res.status(500).json({
      ok: false,
      error: { code: 'HEALTH_FAILED', message: 'Database check failed.' },
    });
  }
});
