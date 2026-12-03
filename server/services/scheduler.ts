import { APP_CONFIG } from '../config.ts';
import { db } from '../db/adapter.ts';
import { isSunday, mostRecentSunday, nowPK, today } from './dates.ts';
import { sendDueScheduledEmails } from './mailer.ts';
import { planAndRunDailyJob } from './messaging.ts';
import { generateWeeklyReport } from './report.ts';
import { getAllSettings } from './settings.ts';

let lastCatchupCheckMs = 0;
let catchupInFlight: Promise<void> | null = null;
let localTimer: NodeJS.Timeout | null = null;
let scheduledEmailTimer: NodeJS.Timeout | null = null;

export async function runCatchupIfNeeded(forceCheck = false): Promise<void> {
  const nowMs = Date.now();
  if (!forceCheck && nowMs - lastCatchupCheckMs < APP_CONFIG.catchupThrottleMs) {
    return;
  }
  if (catchupInFlight) return catchupInFlight;

  lastCatchupCheckMs = nowMs;
  catchupInFlight = (async () => {
    try {
      const settings = await getAllSettings();
      if (settings.dev_date_override) {
        // When developer time travel is active, jobs are triggered explicitly from Dev Console
        return;
      }

      await sendDueScheduledEmails();

      const pk = nowPK();
      const todayStr = today();

      // Daily catch-up: past 9:00 AM PK and no successful daily run for today
      if (pk.hour >= APP_CONFIG.dailyJobHourPK) {
        const dailyRun = await db.queryOne<{ status: string }>(
          `SELECT status FROM job_runs WHERE job = 'daily' AND run_date = ?`,
          [todayStr]
        );
        if (!dailyRun || (dailyRun.status !== 'ok' && dailyRun.status !== 'running')) {
          await planAndRunDailyJob(todayStr, 'catchup');
        }
      }

      // Weekly catch-up: Sunday past 21:00 PK, or any Mon-Sat for the most recent Sunday
      if (settings.weekly_report_enabled) {
        const targetSunday = mostRecentSunday(todayStr);
        const pastWeeklyCutoff = !isSunday(todayStr) || pk.hour >= APP_CONFIG.weeklyJobHourPK;
        if (pastWeeklyCutoff) {
          const existingReport = await db.queryOne<{ status: string }>(
            `SELECT status FROM reports WHERE kind = 'weekly' AND period_to = ?`,
            [targetSunday]
          );
          if (!existingReport) {
            await generateWeeklyReport({ periodTo: targetSunday, trigger: 'catchup' });
          }
        }
      }
    } catch (err) {
      console.error('[scheduler] Catchup error:', err instanceof Error ? err.message : String(err));
    } finally {
      catchupInFlight = null;
    }
  })();

  return catchupInFlight;
}

export function startLocalScheduler(): void {
  if (process.env.VERCEL || localTimer) return;

  localTimer = setInterval(async () => {
    try {
      const settings = await getAllSettings();
      if (settings.dev_date_override) return;

      const pk = nowPK();
      const todayStr = today();

      if (pk.hour >= APP_CONFIG.dailyJobHourPK) {
        const dailyRun = await db.queryOne<{ status: string }>(
          `SELECT status FROM job_runs WHERE job = 'daily' AND run_date = ?`,
          [todayStr]
        );
        if (!dailyRun) {
          await planAndRunDailyJob(todayStr, 'scheduler');
        }
      }

      if (settings.weekly_report_enabled && isSunday(todayStr) && pk.hour >= APP_CONFIG.weeklyJobHourPK) {
        const existingReport = await db.queryOne<{ status: string }>(
          `SELECT status FROM reports WHERE kind = 'weekly' AND period_to = ?`,
          [todayStr]
        );
        if (!existingReport) {
          await generateWeeklyReport({ periodTo: todayStr, trigger: 'scheduler' });
        }
      }
    } catch (err) {
      console.error('[scheduler] Tick error:', err instanceof Error ? err.message : String(err));
    }
  }, 60_000);

  if (localTimer.unref) {
    localTimer.unref();
  }

  scheduledEmailTimer = setInterval(async () => {
    try {
      await sendDueScheduledEmails();
    } catch {
      // handled in mailer
    }
  }, 15_000);

  if (scheduledEmailTimer.unref) {
    scheduledEmailTimer.unref();
  }
}

export function stopLocalScheduler(): void {
  if (localTimer) {
    clearInterval(localTimer);
    localTimer = null;
  }
  if (scheduledEmailTimer) {
    clearInterval(scheduledEmailTimer);
    scheduledEmailTimer = null;
  }
}
