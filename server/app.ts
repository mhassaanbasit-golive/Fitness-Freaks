import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { runMigrations } from './db/migrate.ts';
import { seedDatabase } from './db/seed.ts';
import { requireAuth, requireCsrfHeader } from './middleware/auth.ts';
import { activityRouter } from './routes/activity.ts';
import { authRouter } from './routes/auth.ts';
import { closeRouter } from './routes/close.ts';
import { cronRouter } from './routes/cron.ts';
import { dashboardRouter } from './routes/dashboard.ts';
import { devRouter } from './routes/dev.ts';
import { attendanceRouter, deviceRouter } from './routes/device.ts';
import { healthRouter } from './routes/health.ts';
import { membersRouter } from './routes/members.ts';
import { messagesRouter } from './routes/messages.ts';
import { paymentsRouter } from './routes/payments.ts';
import { exportsRouter, reportsRouter } from './routes/reports.ts';
import { handleBackupZip, settingsRouter, teamRouter } from './routes/settings.ts';
import { validateRuntimeSecrets } from './services/crypto.ts';
import { getAllSettings } from './services/settings.ts';

validateRuntimeSecrets();

let initPromise: Promise<void> | null = null;

export async function ensureInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      await runMigrations();
      await seedDatabase(false);
      await getAllSettings();
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export function createApp(): express.Express {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);

  app.use(
    helmet({
      frameguard: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
      crossOriginResourcePolicy: false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: isProd ? ["'self'"] : ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          fontSrc: ["'self'", 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: null,
          upgradeInsecureRequests: null,
        },
      },
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());

  // Initialize DB & seed once per cold start before handling API routes
  app.use('/api', async (_req, _res, next) => {
    try {
      await ensureInitialized();
      next();
    } catch (err) {
      next(err);
    }
  });

  app.use('/api', requireCsrfHeader);

  app.use('/api/health', healthRouter);
  app.use('/api/cron', cronRouter);
  app.use('/api/auth', authRouter);
  app.use('/api', dashboardRouter);
  app.use('/api/members', membersRouter);
  app.use('/api/payments', paymentsRouter);
  app.use('/api/messages', messagesRouter);
  app.use('/api/close', closeRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/export', exportsRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/team', teamRouter);
  app.get('/api/backup.zip', requireAuth, handleBackupZip);
  app.use('/api/activity', activityRouter);
  app.use('/api/dev', devRouter);
  app.use('/api/device', deviceRouter);
  app.use('/api/attendance', attendanceRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'API route not found.' } });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const msg = err instanceof Error ? err.message : 'Unexpected server error.';
    console.error('[api-error]', msg);
    if (res.headersSent) return;
    res.status(500).json({
      ok: false,
      error: { code: 'SERVER_ERROR', message: 'Something went wrong on the server.' },
    });
  });

  return app;
}

export const app = createApp();
