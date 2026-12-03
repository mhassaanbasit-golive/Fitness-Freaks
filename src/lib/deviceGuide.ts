export const DEVICE_GUIDE_STORAGE_KEY = 'ff_device_onboarded_v1';

export type DevicePlatform = 'ios' | 'android' | 'desktop';

export function detectDevicePlatform(userAgent: string): DevicePlatform {
  const ua = userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/android/.test(ua)) return 'android';
  return 'desktop';
}

export function hasSeenDeviceGuide(storage: Pick<Storage, 'getItem'> | null | undefined): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(DEVICE_GUIDE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markDeviceGuideSeen(storage: Pick<Storage, 'setItem'> | null | undefined): void {
  if (!storage) return;
  try {
    storage.setItem(DEVICE_GUIDE_STORAGE_KEY, '1');
  } catch {
    // ignore storage quota or private mode failures
  }
}

export function shouldAutoShowDeviceGuide(params: {
  storage: Pick<Storage, 'getItem'> | null | undefined;
  search: string;
  tourActive: boolean;
  mustChangePassword: boolean;
}): boolean {
  if (params.tourActive || params.mustChangePassword) return false;
  const sp = new URLSearchParams(params.search);
  if (sp.get('autostart') === '1') return false;
  return !hasSeenDeviceGuide(params.storage);
}
