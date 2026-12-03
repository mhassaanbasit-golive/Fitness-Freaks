export type PaymentMethodPref = 'cash' | 'easypaisa' | 'jazzcash' | 'bank' | 'other';

interface UIPrefs {
  customCursor: boolean;
  reduceMotion: boolean;
  lastPaymentMethod: PaymentMethodPref;
}

const KEY = 'ff_ui_prefs_v1';

const DEFAULTS: UIPrefs = {
  customCursor: true,
  reduceMotion: false,
  lastPaymentMethod: 'cash',
};

export function readUIPrefs(): UIPrefs {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<UIPrefs>;
    return {
      customCursor: typeof parsed.customCursor === 'boolean' ? parsed.customCursor : DEFAULTS.customCursor,
      reduceMotion: typeof parsed.reduceMotion === 'boolean' ? parsed.reduceMotion : DEFAULTS.reduceMotion,
      lastPaymentMethod: parsed.lastPaymentMethod ?? DEFAULTS.lastPaymentMethod,
    };
  } catch {
    return DEFAULTS;
  }
}

export function writeUIPrefs(patch: Partial<UIPrefs>): UIPrefs {
  const next = { ...readUIPrefs(), ...patch };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent('ff-prefs-changed', { detail: next }));
  return next;
}
