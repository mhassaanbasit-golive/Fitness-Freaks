import { db, type DbExecutor } from './adapter.ts';

const MIGRATION_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS schema_version (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL,
    email TEXT,
    password_hash TEXT,
    must_change_password INTEGER DEFAULT 1,
    token_version INTEGER DEFAULT 1,
    tour_done INTEGER DEFAULT 0,
    active INTEGER DEFAULT 1,
    last_login_at TEXT,
    created_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT,
    updated_by TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS secrets (
    key TEXT PRIMARY KEY,
    value_encrypted TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY,
    member_code TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    photo_data TEXT,
    join_date TEXT NOT NULL,
    anchor_day INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    monthly_fee INTEGER NOT NULL,
    discount INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    is_test INTEGER DEFAULT 0,
    messages_enabled INTEGER DEFAULT 1,
    messages_start_date TEXT,
    promise_until TEXT,
    promise_note TEXT,
    frozen_from TEXT,
    inactive_since TEXT,
    device_user_id TEXT UNIQUE,
    created_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_members_status ON members (status)`,
  `CREATE INDEX IF NOT EXISTS idx_members_full_name ON members (full_name)`,
  `CREATE INDEX IF NOT EXISTS idx_members_phone ON members (phone)`,

  `CREATE TABLE IF NOT EXISTS fee_cycles (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL,
    due_date TEXT NOT NULL,
    amount_due INTEGER NOT NULL,
    amount_paid INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open',
    paid_on TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(member_id, due_date)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_fee_cycles_member_status ON fee_cycles (member_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_fee_cycles_due_status ON fee_cycles (due_date, status)`,

  `CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    method TEXT NOT NULL,
    paid_on TEXT NOT NULL,
    note TEXT,
    recorded_by TEXT NOT NULL,
    recorded_at TEXT NOT NULL,
    is_historical INTEGER DEFAULT 0,
    voided INTEGER DEFAULT 0,
    void_reason TEXT,
    voided_by TEXT,
    voided_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_payments_paid_on ON payments (paid_on)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_member_id ON payments (member_id)`,

  `CREATE TABLE IF NOT EXISTS payment_allocations (
    id TEXT PRIMARY KEY,
    payment_id TEXT NOT NULL,
    cycle_id TEXT NOT NULL,
    amount INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_payment_allocations_payment ON payment_allocations (payment_id)`,
  `CREATE INDEX IF NOT EXISTS idx_payment_allocations_cycle ON payment_allocations (cycle_id)`,

  `CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    dedupe_key TEXT UNIQUE NOT NULL,
    member_id TEXT NOT NULL,
    cycle_id TEXT,
    payment_id TEXT,
    type TEXT NOT NULL,
    channel TEXT NOT NULL,
    planned_for TEXT NOT NULL,
    status TEXT NOT NULL,
    subject TEXT,
    body TEXT NOT NULL,
    html TEXT,
    to_address TEXT,
    error TEXT,
    attempts INTEGER DEFAULT 0,
    days_late INTEGER,
    amount INTEGER,
    scheduled_at TEXT,
    sent_at TEXT,
    sent_by TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_messages_plan_chan_status ON messages (planned_for, channel, status)`,
  `CREATE INDEX IF NOT EXISTS idx_messages_member_type ON messages (member_id, type)`,

  `CREATE TABLE IF NOT EXISTS daily_closes (
    id TEXT PRIMARY KEY,
    close_date TEXT UNIQUE NOT NULL,
    closed_by TEXT NOT NULL,
    closed_at TEXT NOT NULL,
    collected_amount INTEGER,
    paid_count INTEGER,
    unpaid_count INTEGER,
    promised_count INTEGER,
    note TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS daily_close_items (
    id TEXT PRIMARY KEY,
    close_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    decision TEXT NOT NULL,
    balance_snapshot INTEGER,
    days_late_snapshot INTEGER,
    promise_date TEXT,
    note TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_daily_close_items_close ON daily_close_items (close_id)`,

  `CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    period_from TEXT NOT NULL,
    period_to TEXT NOT NULL,
    status TEXT NOT NULL,
    sent_to TEXT,
    sent_at TEXT,
    subject TEXT,
    html TEXT,
    summary_json TEXT,
    csv TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(kind, period_to)
  )`,

  `CREATE TABLE IF NOT EXISTS activity_log (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    user_name TEXT,
    action TEXT NOT NULL,
    entity_type TEXT,
    entity_id TEXT,
    summary TEXT NOT NULL,
    meta TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_activity_log_created_at ON activity_log (created_at)`,

  `CREATE TABLE IF NOT EXISTS job_runs (
    id TEXT PRIMARY KEY,
    job TEXT NOT NULL,
    run_date TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT,
    status TEXT,
    planned INTEGER DEFAULT 0,
    sent INTEGER DEFAULT 0,
    failed INTEGER DEFAULT 0,
    details TEXT,
    trigger TEXT,
    UNIQUE(job, run_date)
  )`,

  `CREATE TABLE IF NOT EXISTS login_attempts (
    id TEXT PRIMARY KEY,
    key TEXT NOT NULL,
    success INTEGER,
    attempted_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_login_attempts_key ON login_attempts (key, attempted_at)`,

  `CREATE TABLE IF NOT EXISTS attendance_logs (
    id TEXT PRIMARY KEY,
    member_id TEXT,
    device_user_id TEXT NOT NULL,
    punched_at TEXT NOT NULL,
    source TEXT NOT NULL,
    UNIQUE(device_user_id, punched_at)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_attendance_member ON attendance_logs (member_id, punched_at)`,
];

export async function runMigrations(executor?: DbExecutor): Promise<void> {
  const exec = executor ?? db;
  for (const stmt of MIGRATION_STATEMENTS) {
    await exec.run(stmt);
  }
  try {
    await exec.run(`ALTER TABLE messages ADD COLUMN scheduled_at TEXT`);
  } catch {
    // Column already exists
  }
  await exec.run(
    `INSERT INTO schema_version (version, applied_at) VALUES (?, ?) ON CONFLICT (version) DO NOTHING`,
    [1, new Date().toISOString()]
  );
}
