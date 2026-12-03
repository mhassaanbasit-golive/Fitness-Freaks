import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './lib/api';
import { markDeviceGuideSeen, shouldAutoShowDeviceGuide } from './lib/deviceGuide';
import { getTodayFallback } from './lib/pwa';
import { readUIPrefs } from './lib/prefs';
import { AppShell } from './components/AppShell';
import { GuidedTour } from './components/GuidedTour';
import { MarkPaidDrawer } from './components/MarkPaidDrawer';
import { MemberFormDrawer } from './components/MemberFormDrawer';
import { NewDeviceGuideModal } from './components/NewDeviceGuideModal';
import { PortalContext, type AuthUserClient } from './components/PortalContext';
import { Skeleton } from './components/ui/Feedback';
import { CustomCursor } from './motion/CustomCursor';
import { RouteTransition } from './motion/RouteTransition';

import { LoginPage } from './pages/LoginPage';
import { SetupPage } from './pages/SetupPage';
import { TodayPage } from './pages/TodayPage';
import { MembersPage } from './pages/MembersPage';
import { MemberProfilePage } from './pages/MemberProfilePage';
import { PaymentsPage } from './pages/PaymentsPage';
import { MessagesPage } from './pages/MessagesPage';
import { DailyClosePage } from './pages/DailyClosePage';
import { ActivityPage } from './pages/ActivityPage';
import { GuidePage } from './pages/GuidePage';
import { NotFoundPage } from './pages/NotFoundPage';

const ImportPage = lazy(() => import('./pages/ImportPage').then((m) => ({ default: m.ImportPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const DevConsolePage = lazy(() => import('./pages/DevConsolePage').then((m) => ({ default: m.DevConsolePage })));
const AttendancePage = lazy(() =>
  import('./features/attendance/AttendancePage').then((m) => ({ default: m.AttendancePage }))
);

function LazyFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-14 w-64" />
      <Skeleton className="h-72 w-full rounded-[28px]" />
    </div>
  );
}

export default function App() {
  const location = useLocation();
  const qc = useQueryClient();

  const [user, setUser] = useState<AuthUserClient | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);

  const [markPaidOpen, setMarkPaidOpen] = useState(false);
  const [markPaidMemberId, setMarkPaidMemberId] = useState<string | undefined>(undefined);

  const [memberFormOpen, setMemberFormOpen] = useState(false);
  const [memberFormId, setMemberFormId] = useState<string | null | undefined>(undefined);

  const [tourActive, setTourActive] = useState(false);
  const [deviceGuideOpen, setDeviceGuideOpen] = useState(false);
  const [reduceMotionPref, setReduceMotionPref] = useState(() => readUIPrefs().reduceMotion);

  useEffect(() => {
    const syncPrefs = () => setReduceMotionPref(readUIPrefs().reduceMotion);
    window.addEventListener('ff-prefs-changed', syncPrefs);
    return () => window.removeEventListener('ff-prefs-changed', syncPrefs);
  }, []);

  useEffect(() => {
    Promise.all([
      apiFetch<{ user: AuthUserClient }>('/api/auth/me').catch(() => null),
      apiFetch<{ setupRequired: boolean }>('/api/auth/setup-status').catch(() => ({ setupRequired: false })),
    ])
      .then(([meRes, setupRes]) => {
        if (meRes?.user) {
          setUser(meRes.user);
          const needsTour = meRes.user.tour_done === 0 && meRes.user.must_change_password === 0;
          if (needsTour) {
            setTourActive(true);
          } else if (
            shouldAutoShowDeviceGuide({
              storage: typeof window !== 'undefined' ? window.localStorage : null,
              search: typeof window !== 'undefined' ? window.location.search : '',
              tourActive: needsTour,
              mustChangePassword: meRes.user.must_change_password === 1,
            })
          ) {
            setDeviceGuideOpen(true);
          }
        } else {
          setUser(null);
          setSetupRequired(Boolean(setupRes?.setupRequired));
        }
      })
      .finally(() => setAuthChecked(true));
  }, []);

  const { data: metaToday } = useQuery({
    queryKey: ['today'],
    queryFn: () =>
      apiFetch<{
        today: string;
        featureAttendance: boolean;
        devDateOverride: string | null;
      }>('/api/today'),
    enabled: Boolean(user),
    staleTime: 30_000,
  });

  const todayStr = metaToday?.today ?? getTodayFallback();
  const featureAttendance = Boolean(metaToday?.featureAttendance);
  const devDateOverride = metaToday?.devDateOverride ?? null;

  if (!authChecked) {
    return (
      <div className="min-h-dvh bg-[#050505] flex items-center justify-center">
        <div className="h-12 w-12 rounded-full border-2 border-[#E6FF3F] border-t-transparent animate-spin" />
      </div>
    );
  }

  if (location.pathname === '/setup') {
    return (
      <>
        {!reduceMotionPref ? <div className="film-grain" aria-hidden="true" /> : null}
        <SetupPage onSetupComplete={() => setSetupRequired(false)} />
      </>
    );
  }

  if (!user) {
    if (setupRequired) {
      return <Navigate to="/setup" replace />;
    }
    return (
      <>
        <CustomCursor />
        {!reduceMotionPref ? <div className="film-grain" aria-hidden="true" /> : null}
        <Routes>
          <Route
            path="/login"
            element={
              <LoginPage
                onLoginSuccess={(loggedUser) => {
                  setUser(loggedUser);
                  const needsTour = loggedUser.tour_done === 0;
                  if (needsTour) {
                    setTourActive(true);
                  } else if (
                    shouldAutoShowDeviceGuide({
                      storage: typeof window !== 'undefined' ? window.localStorage : null,
                      search: typeof window !== 'undefined' ? window.location.search : '',
                      tourActive: needsTour,
                      mustChangePassword: loggedUser.must_change_password === 1,
                    })
                  ) {
                    setDeviceGuideOpen(true);
                  }
                  qc.invalidateQueries();
                }}
              />
            }
          />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </>
    );
  }

  return (
    <PortalContext.Provider
      value={{
        user,
        setUser,
        todayStr,
        featureAttendance,
        devDateOverride,
        openMarkPaid: (memberId?: string) => {
          setMarkPaidMemberId(memberId);
          setMarkPaidOpen(true);
        },
        openMemberForm: (memberId?: string | null) => {
          setMemberFormId(memberId ?? null);
          setMemberFormOpen(true);
        },
        startTour: () => {
          markDeviceGuideSeen(typeof window !== 'undefined' ? window.localStorage : null);
          setDeviceGuideOpen(false);
          setTourActive(true);
        },
        openDeviceGuide: () => setDeviceGuideOpen(true),
      }}
    >
      <CustomCursor />
      {!reduceMotionPref ? <div className="film-grain" aria-hidden="true" /> : null}

      <AppShell>
        <RouteTransition>
          <Suspense fallback={<LazyFallback />}>
            <Routes>
              <Route path="/login" element={<Navigate to="/" replace />} />
              <Route path="/" element={<TodayPage />} />
              <Route path="/today" element={<TodayPage />} />
              <Route path="/members" element={<MembersPage />} />
              <Route path="/members/import" element={<ImportPage />} />
              <Route path="/members/:id" element={<MemberProfilePage />} />
              <Route path="/payments" element={<PaymentsPage />} />
              <Route path="/messages" element={<MessagesPage />} />
              <Route path="/close" element={<DailyClosePage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/activity" element={<ActivityPage />} />
              <Route path="/guide" element={<GuidePage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/_dev" element={<DevConsolePage />} />
              <Route path="/attendance" element={<AttendancePage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </RouteTransition>
      </AppShell>

      <MarkPaidDrawer
        open={markPaidOpen}
        initialMemberId={markPaidMemberId}
        todayStr={todayStr}
        onClose={() => setMarkPaidOpen(false)}
      />

      <MemberFormDrawer
        open={memberFormOpen}
        memberId={memberFormId}
        todayStr={todayStr}
        featureAttendance={featureAttendance}
        onClose={() => setMemberFormOpen(false)}
      />

      <GuidedTour
        active={tourActive}
        onFinish={() => {
          setTourActive(false);
          markDeviceGuideSeen(typeof window !== 'undefined' ? window.localStorage : null);
          setUser((u) => (u ? { ...u, tour_done: 1 } : u));
        }}
      />

      <NewDeviceGuideModal
        open={deviceGuideOpen}
        userName={user.full_name}
        onClose={() => {
          markDeviceGuideSeen(typeof window !== 'undefined' ? window.localStorage : null);
          setDeviceGuideOpen(false);
        }}
        onStartTour={() => {
          markDeviceGuideSeen(typeof window !== 'undefined' ? window.localStorage : null);
          setDeviceGuideOpen(false);
          setTourActive(true);
        }}
      />
    </PortalContext.Provider>
  );
}
