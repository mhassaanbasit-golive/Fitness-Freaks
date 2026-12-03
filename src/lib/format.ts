const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatRs(amount: number | null | undefined): string {
  const n = Math.max(0, Math.round(Number(amount ?? 0)));
  return `Rs ${n.toLocaleString('en-US')}`;
}

export function formatCount(n: number | null | undefined): string {
  return Math.round(Number(n ?? 0)).toLocaleString('en-US');
}

export function formatHuman(dateStr: string | null | undefined): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr ?? '';
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${d} ${SHORT_MONTHS[m - 1]} ${y}`;
}

export function formatShortDate(dateStr: string | null | undefined): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr ?? '';
  const [, m, d] = dateStr.split('-').map(Number);
  return `${d} ${SHORT_MONTHS[m - 1]}`;
}

export function formatWeekday(dateStr: string | null | undefined): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr ?? '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${WEEKDAYS[dt.getUTCDay()]}, ${d} ${FULL_MONTHS[m - 1]}`;
}

export function formatTimePK(isoStr: string | null | undefined): string {
  if (!isoStr) return '';
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Karachi',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(isoStr));
  } catch {
    return '';
  }
}

export function formatPKDateTime(isoStr: string | null | undefined): string {
  if (!isoStr) return '';
  try {
    const dt = new Date(isoStr);
    const datePart = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
    const timePart = formatTimePK(isoStr);
    return `${formatShortDate(datePart)} at ${timePart}`;
  } catch {
    return '';
  }
}

export function getNowPKTimeString(): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Karachi',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date());
}

export function formatPhoneLocal(e164: string | null | undefined): string {
  if (!e164) return '';
  const digits = e164.replace(/\D/g, '');
  if (digits.startsWith('923') && digits.length === 12) {
    const local = '0' + digits.slice(2);
    return `${local.slice(0, 4)} ${local.slice(4)}`;
  }
  return e164;
}

export function whatsappDigits(e164: string | null | undefined): string {
  if (!e164) return '';
  const digits = e164.replace(/\D/g, '');
  if (digits.startsWith('923') && digits.length === 12) return digits;
  if (digits.startsWith('03') && digits.length === 11) return '92' + digits.slice(1);
  return digits;
}

export function normalisePhoneClient(raw: string): { ok: true; e164: string } | { ok: false; error: string } {
  const cleaned = raw.replace(/[\s\-().]/g, '');
  if (/^03\d{9}$/.test(cleaned)) return { ok: true, e164: `+92${cleaned.slice(1)}` };
  if (/^3\d{9}$/.test(cleaned)) return { ok: true, e164: `+92${cleaned}` };
  if (/^\+923\d{9}$/.test(cleaned)) return { ok: true, e164: cleaned };
  if (/^923\d{9}$/.test(cleaned)) return { ok: true, e164: `+${cleaned}` };
  if (/^00923\d{9}$/.test(cleaned)) return { ok: true, e164: `+${cleaned.slice(2)}` };
  return { ok: false, error: 'That phone number is not valid. Use a Pakistani mobile like 0300 1234567.' };
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'FF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function addDaysClient(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

export function addMonthsClampedClient(dateStr: string, months: number, anchorDay: number): string {
  const [y, m] = dateStr.split('-').map(Number);
  const totalMonths = y * 12 + (m - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth0 = ((totalMonths % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth0 + 1, 0)).getUTCDate();
  const clamped = Math.min(Math.max(1, anchorDay), maxDay);
  return `${targetYear}-${String(targetMonth0 + 1).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
}

export async function resizeAndCompressPhoto(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPEG, PNG, or WebP photo.');
  }

  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not process image.');

  const size = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - size) / 2;
  const sy = (bitmap.height - size) / 2;
  ctx.drawImage(bitmap, sx, sy, size, size, 0, 0, 480, 480);
  bitmap.close();

  let quality = 0.82;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length * 0.75 > 88 * 1024 && quality > 0.35) {
    quality -= 0.08;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  return dataUrl;
}
