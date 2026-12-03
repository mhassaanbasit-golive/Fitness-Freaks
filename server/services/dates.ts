import { formatInTimeZone } from 'date-fns-tz';
import { APP_CONFIG } from '../config.ts';

const TZ = APP_CONFIG.timeZone;

let cachedDateOverride: string | null = null;

export function setCachedDateOverride(dateStr: string | null): void {
  cachedDateOverride = dateStr && isValidYMD(dateStr) ? dateStr : null;
}

export function getCachedDateOverride(): string | null {
  return cachedDateOverride;
}

export function isValidYMD(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function realToday(): string {
  return formatInTimeZone(new Date(), TZ, 'yyyy-MM-dd');
}

export function today(override?: string | null): string {
  if (override && isValidYMD(override)) return override;
  if (cachedDateOverride && isValidYMD(cachedDateOverride)) return cachedDateOverride;
  return realToday();
}

export function nowPK(): { date: string; time24: string; time12: string; hour: number; minute: number } {
  const now = new Date();
  const date = formatInTimeZone(now, TZ, 'yyyy-MM-dd');
  const time24 = formatInTimeZone(now, TZ, 'HH:mm');
  const time12 = formatInTimeZone(now, TZ, 'h:mm a');
  const [hStr, mStr] = time24.split(':');
  return {
    date,
    time24,
    time12,
    hour: Number(hStr),
    minute: Number(mStr),
  };
}

export function pkTimeHHMM(isoTimestamp?: string): string {
  const dt = isoTimestamp ? new Date(isoTimestamp) : new Date();
  return formatInTimeZone(dt, TZ, 'h:mm a');
}

export function pkDateOfTimestamp(isoTimestamp: string): string {
  return formatInTimeZone(new Date(isoTimestamp), TZ, 'yyyy-MM-dd');
}

function daysInMonthUTC(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

export function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

export function addMonthsClamped(dateStr: string, months: number, anchorDay: number): string {
  const [y, m] = dateStr.split('-').map(Number);
  const totalMonths = y * 12 + (m - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth0 = ((totalMonths % 12) + 12) % 12;
  const maxDay = daysInMonthUTC(targetYear, targetMonth0);
  const clampedDay = Math.min(Math.max(1, anchorDay), maxDay);
  const mm = String(targetMonth0 + 1).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

export function diffDays(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  const msA = Date.UTC(ya, ma - 1, da);
  const msB = Date.UTC(yb, mb - 1, db);
  return Math.round((msA - msB) / 86_400_000);
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatHuman(dateStr: string): string {
  if (!isValidYMD(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${d} ${SHORT_MONTHS[m - 1]} ${y}`;
}

export function formatShortDate(dateStr: string): string {
  if (!isValidYMD(dateStr)) return dateStr;
  const [, m, d] = dateStr.split('-').map(Number);
  return `${d} ${SHORT_MONTHS[m - 1]}`;
}

export function formatMonthName(dateStr: string): string {
  if (!isValidYMD(dateStr)) return '';
  const [, m] = dateStr.split('-').map(Number);
  return FULL_MONTHS[m - 1];
}

export function formatMonthYear(dateStr: string): string {
  if (!isValidYMD(dateStr)) return dateStr;
  const [y, m] = dateStr.split('-').map(Number);
  return `${FULL_MONTHS[m - 1]} ${y}`;
}

export function formatWeekday(dateStr: string): string {
  if (!isValidYMD(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${WEEKDAYS[dt.getUTCDay()]}, ${d} ${FULL_MONTHS[m - 1]}`;
}

export function dayOfWeekUTC(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function startOfWeek(dateStr: string): string {
  const dow = dayOfWeekUTC(dateStr); // 0=Sun..6=Sat
  const offset = dow === 0 ? -6 : 1 - dow;
  return addDays(dateStr, offset);
}

export function isSunday(dateStr: string): boolean {
  return dayOfWeekUTC(dateStr) === 0;
}

export function mostRecentSunday(dateStr: string): string {
  const dow = dayOfWeekUTC(dateStr);
  return addDays(dateStr, -dow);
}

export function parseFlexibleDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (isValidYMD(s)) return s;

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const candidate = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      return isValidYMD(candidate) ? candidate : null;
    }
    return null;
  }

  // DD Mon YYYY or D Mon YYYY (e.g., 31 Dec 2025)
  const dMonY = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/);
  if (dMonY) {
    const d = Number(dMonY[1]);
    const monStr = dMonY[2].slice(0, 3).toLowerCase();
    const y = Number(dMonY[3]);
    const mIdx = SHORT_MONTHS.findIndex((m) => m.toLowerCase() === monStr);
    if (mIdx >= 0) {
      const candidate = `${y}-${String(mIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      return isValidYMD(candidate) ? candidate : null;
    }
  }

  return null;
}

export function dayOfMonth(dateStr: string): number {
  return Number(dateStr.split('-')[2]);
}

export function yearMonthOf(dateStr: string): string {
  return dateStr.slice(0, 7);
}
