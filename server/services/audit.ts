import crypto from 'node:crypto';
import { db, type DbExecutor } from '../db/adapter.ts';

export interface LogActivityParams {
  userId?: string | null;
  userName?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  summary: string;
  meta?: Record<string, unknown> | null;
  createdAt?: string;
}

export async function logActivity(
  params: LogActivityParams,
  executor?: DbExecutor
): Promise<void> {
  const exec = executor ?? db;
  await exec.run(
    `INSERT INTO activity_log (id, user_id, user_name, action, entity_type, entity_id, summary, meta, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      crypto.randomUUID(),
      params.userId ?? null,
      params.userName ?? 'System',
      params.action,
      params.entityType ?? null,
      params.entityId ?? null,
      params.summary,
      params.meta ? JSON.stringify(params.meta) : null,
      params.createdAt ?? new Date().toISOString(),
    ]
  );
}
