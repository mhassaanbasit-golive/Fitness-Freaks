import React, { createContext, useContext } from 'react';

export interface AuthUserClient {
  id: string;
  username: string;
  full_name: string;
  role: 'owner' | 'manager';
  email: string | null;
  must_change_password: number;
  token_version: number;
  tour_done: number;
  active: number;
  last_login_at: string | null;
}

export interface PortalContextValue {
  user: AuthUserClient;
  setUser: React.Dispatch<React.SetStateAction<AuthUserClient | null>>;
  todayStr: string;
  featureAttendance: boolean;
  devDateOverride: string | null;
  openMarkPaid: (memberId?: string) => void;
  openMemberForm: (memberId?: string | null) => void;
  startTour: () => void;
  openDeviceGuide: () => void;
}

export const PortalContext = createContext<PortalContextValue | null>(null);

export function usePortal() {
  const ctx = useContext(PortalContext);
  if (!ctx) throw new Error('usePortal must be used inside PortalContext');
  return ctx;
}
