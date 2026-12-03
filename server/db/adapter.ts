import fs from 'node:fs';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';

export type Dialect = 'pg' | 'sqlite';

export interface DbExecutor {
  dialect: Dialect;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number }>;
}

interface SqliteStatement {
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { changes: number | bigint };
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

function toPgSql(sql: string): string {
  let idx = 0;
  let inSingle = false;
  let out = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      inSingle = !inSingle;
      out += ch;
    } else if (ch === '?' && !inSingle) {
      idx += 1;
      out += `$${idx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function normalizeParams(params: unknown[] = []): unknown[] {
  return params.map((p) => (p === undefined ? null : p));
}

class PostgresExecutor implements DbExecutor {
  dialect: Dialect = 'pg';
  constructor(private readonly client: Pool | PoolClient) {}

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.client.query(toPgSql(sql), normalizeParams(params));
    return res.rows as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const rows = await this.query<T>(sql, params);
    return rows[0] ?? null;
  }

  async run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    const res = await this.client.query(toPgSql(sql), normalizeParams(params));
    return { changes: res.rowCount ?? 0 };
  }
}

class SqliteExecutor implements DbExecutor {
  dialect: Dialect = 'sqlite';
  constructor(private readonly db: SqliteDatabase) {}

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    const rows = stmt.all(...(normalizeParams(params) as []));
    return rows as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const rows = await this.query<T>(sql, params);
    return rows[0] ?? null;
  }

  async run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    const stmt = this.db.prepare(sql);
    const info = stmt.run(...(normalizeParams(params) as []));
    return { changes: Number(info.changes ?? 0) };
  }
}

let pgPool: Pool | null = null;
let sqliteDb: SqliteDatabase | null = null;
let sqliteTxTail: Promise<unknown> = Promise.resolve();

function getDialect(): Dialect {
  const url = process.env.DATABASE_URL?.trim();
  return url ? 'pg' : 'sqlite';
}

async function getPgPool(): Promise<Pool> {
  if (!pgPool) {
    const { Pool: PgPool } = await import('pg');
    const url = process.env.DATABASE_URL?.trim();
    pgPool = new PgPool({
      connectionString: url,
      max: 3,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return pgPool;
}

async function getSqliteDb(): Promise<SqliteDatabase> {
  if (!sqliteDb) {
    const dbPath = process.env.SQLITE_PATH?.trim() || path.resolve(process.cwd(), 'data', 'fitness.sqlite');
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(dbPath) as unknown as SqliteDatabase;
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
    db.exec('PRAGMA foreign_keys = OFF;');
    sqliteDb = db;
  }
  return sqliteDb;
}

export const db = {
  get dialect(): Dialect {
    return getDialect();
  },

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    if (getDialect() === 'pg') {
      const pool = await getPgPool();
      return new PostgresExecutor(pool).query<T>(sql, params);
    }
    const sqlite = await getSqliteDb();
    return new SqliteExecutor(sqlite).query<T>(sql, params);
  },

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    if (getDialect() === 'pg') {
      const pool = await getPgPool();
      return new PostgresExecutor(pool).queryOne<T>(sql, params);
    }
    const sqlite = await getSqliteDb();
    return new SqliteExecutor(sqlite).queryOne<T>(sql, params);
  },

  async run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    if (getDialect() === 'pg') {
      const pool = await getPgPool();
      return new PostgresExecutor(pool).run(sql, params);
    }
    const sqlite = await getSqliteDb();
    return new SqliteExecutor(sqlite).run(sql, params);
  },

  async tx<T>(fn: (t: DbExecutor) => Promise<T>): Promise<T> {
    if (getDialect() === 'pg') {
      const pool = await getPgPool();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const exec = new PostgresExecutor(client);
        const result = await fn(exec);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    }

    const sqlite = await getSqliteDb();
    const runTx = async () => {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const exec = new SqliteExecutor(sqlite);
        const result = await fn(exec);
        sqlite.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          sqlite.exec('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw err;
      }
    };

    const next = sqliteTxTail.then(runTx, runTx);
    sqliteTxTail = next.catch(() => undefined);
    return next;
  },

  async close(): Promise<void> {
    if (pgPool) {
      await pgPool.end();
      pgPool = null;
    }
    if (sqliteDb) {
      sqliteDb.close();
      sqliteDb = null;
    }
  },
};
