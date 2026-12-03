import { APP_CONFIG } from '../config.ts';
import { db, type DbExecutor } from '../db/adapter.ts';
import { setCachedDateOverride } from './dates.ts';
import { DEFAULT_TEMPLATES, type TemplatesConfig } from './templates.ts';

export type EmailState = 'unknown' | 'ok' | 'needs_app_password' | 'error';

export interface AppSettings {
  gym_name: string;
  gym_address: string;
  gym_section: string;
  gym_phone: string;
  gym_email: string;
  default_fee: number;
  pre_due_days: number;
  overdue_start_days: number;
  due_day_nudge_enabled: boolean;
  messaging_enabled: boolean;
  email_enabled: boolean;
  daily_email_cap: number;
  owner_report_emails: string[];
  report_also_to_manager: boolean;
  weekly_report_enabled: boolean;
  templates: TemplatesConfig;
  logo_data: string | null;
  feature_attendance: boolean;
  device_lock_enabled: boolean;
  device_lock_grace_days: number;
  device_api_key_hash: string | null;
  dev_date_override: string | null;
  seeded: boolean;
  email_state: EmailState;
}

export const DEFAULT_SETTINGS: AppSettings = {
  gym_name: 'Fitness Freaks',
  gym_address: 'DHA EME Sector, Lahore',
  gym_section: 'Boys Section',
  gym_phone: '',
  gym_email: APP_CONFIG.gymInboxEmail,
  default_fee: APP_CONFIG.defaultMonthlyFee,
  pre_due_days: APP_CONFIG.defaultPreDueDays,
  overdue_start_days: APP_CONFIG.defaultOverdueStartDays,
  due_day_nudge_enabled: false,
  messaging_enabled: true,
  email_enabled: true,
  daily_email_cap: APP_CONFIG.defaultDailyEmailCap,
  owner_report_emails: [APP_CONFIG.ownerDefaultEmail],
  report_also_to_manager: false,
  weekly_report_enabled: true,
  templates: DEFAULT_TEMPLATES,
  logo_data: null,
  feature_attendance: false,
  device_lock_enabled: false,
  device_lock_grace_days: APP_CONFIG.defaultGraceDays,
  device_api_key_hash: null,
  dev_date_override: null,
  seeded: false,
  email_state: 'unknown',
};

interface SettingRow {
  key: string;
  value: string;
}

export async function getAllSettings(executor?: DbExecutor): Promise<AppSettings> {
  const exec = executor ?? db;
  const rows = await exec.query<SettingRow>('SELECT key, value FROM settings');
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };

  for (const row of rows) {
    if (row.key in DEFAULT_SETTINGS) {
      try {
        const parsed = JSON.parse(row.value);
        if (row.key === 'templates' && parsed && typeof parsed === 'object') {
          merged.templates = { ...DEFAULT_TEMPLATES, ...parsed };
        } else {
          merged[row.key] = parsed;
        }
      } catch {
        // keep default if corrupt
      }
    }
  }

  const typed = merged as unknown as AppSettings;
  setCachedDateOverride(typed.dev_date_override);
  return typed;
}

export async function getSetting<K extends keyof AppSettings>(
  key: K,
  executor?: DbExecutor
): Promise<AppSettings[K]> {
  const exec = executor ?? db;
  const row = await exec.queryOne<SettingRow>('SELECT key, value FROM settings WHERE key = ?', [key]);
  if (!row) return DEFAULT_SETTINGS[key];
  try {
    const parsed = JSON.parse(row.value) as AppSettings[K];
    if (key === 'dev_date_override') {
      setCachedDateOverride(parsed as string | null);
    }
    return parsed;
  } catch {
    return DEFAULT_SETTINGS[key];
  }
}

export async function setSetting<K extends keyof AppSettings>(
  key: K,
  value: AppSettings[K],
  updatedBy: string,
  executor?: DbExecutor
): Promise<void> {
  const exec = executor ?? db;
  const now = new Date().toISOString();
  const json = JSON.stringify(value);
  await exec.run(
    `INSERT INTO settings (key, value, updated_at, updated_by)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    [key, json, now, updatedBy]
  );
  if (key === 'dev_date_override') {
    setCachedDateOverride(value as string | null);
  }
}

export async function setManySettings(
  patch: Partial<AppSettings>,
  updatedBy: string,
  executor?: DbExecutor
): Promise<void> {
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined && k in DEFAULT_SETTINGS) {
      await setSetting(k as keyof AppSettings, v as AppSettings[keyof AppSettings], updatedBy, executor);
    }
  }
}

export async function ensureDefaultSettings(executor?: DbExecutor): Promise<void> {
  const exec = executor ?? db;
  const now = new Date().toISOString();
  for (const [key, val] of Object.entries(DEFAULT_SETTINGS)) {
    await exec.run(
      `INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO NOTHING`,
      [key, JSON.stringify(val), now, 'system']
    );
  }
}
