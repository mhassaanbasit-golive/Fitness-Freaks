export type PhoneResult =
  | { ok: true; e164: string }
  | { ok: false; error: string };

const INVALID_MSG = 'That phone number is not valid. Use a Pakistani mobile like 0300 1234567.';

export function normalisePhone(raw: string | null | undefined): PhoneResult {
  if (!raw) return { ok: false, error: INVALID_MSG };
  const cleaned = raw.replace(/[\s\-().]/g, '');
  let digits = '';

  if (/^03\d{9}$/.test(cleaned)) {
    digits = '92' + cleaned.slice(1);
  } else if (/^3\d{9}$/.test(cleaned)) {
    digits = '92' + cleaned;
  } else if (/^\+923\d{9}$/.test(cleaned)) {
    digits = cleaned.slice(1);
  } else if (/^923\d{9}$/.test(cleaned)) {
    digits = cleaned;
  } else if (/^00923\d{9}$/.test(cleaned)) {
    digits = cleaned.slice(2);
  } else {
    return { ok: false, error: INVALID_MSG };
  }

  return { ok: true, e164: `+${digits}` };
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

export function maskPhone(e164: string | null | undefined): string {
  if (!e164) return '-';
  if (e164.length < 6) return '***';
  return `${e164.slice(0, 5)}***${e164.slice(-2)}`;
}

export function maskEmail(email: string | null | undefined): string {
  if (!email || !email.includes('@')) return '-';
  const [local, domain] = email.split('@');
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}
