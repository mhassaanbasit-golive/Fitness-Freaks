import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  BookOpen,
  CalendarCheck,
  ChartBar,
  ChatCircleText,
  ClockCounterClockwise,
  CurrencyCircleDollar,
  DeviceMobile,
  DownloadSimple,
  EnvelopeSimple,
  Fingerprint,
  GearSix,
  House,
  List,
  MagnifyingGlass,
  Plus,
  SignOut,
  Users,
  X,
} from '@phosphor-icons/react';
import { apiFetch } from '../lib/api';
import { formatHuman, formatPhoneLocal, formatShortDate, getNowPKTimeString } from '../lib/format';
import { useOnlineStatus, usePWAInstall } from '../lib/pwa';
import { usePortal } from './PortalContext';
import { Avatar } from './ui/Avatar';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';
import { Drawer } from './ui/Drawer';
import { StatusPill, type DerivedStatus } from './ui/StatusPill';

interface SearchMember {
  id: string;
  member_code: string;
  full_name: string;
  phone: string | null;
  has_photo: boolean;
  derived: { derivedStatus: DerivedStatus; daysLate: number };
}

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, setUser, todayStr, featureAttendance, devDateOverride, openMarkPaid, openMemberForm, openDeviceGuide } = usePortal();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [railExpanded, setRailExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const [pkTime, setPkTime] = useState(() => getNowPKTimeString());

  const searchInputRef = useRef<HTMLInputElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const gPressedRef = useRef(false);

  useEffect(() => {
    const id = setInterval(() => setPkTime(getNowPKTimeString()), 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
        setBellOpen(false);
        setUserMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === '/' && !isTyping) {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
        return;
      }

      if (isTyping) return;

      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }

      if (e.key === 'g') {
        gPressedRef.current = true;
        setTimeout(() => {
          gPressedRef.current = false;
        }, 900);
        return;
      }

      if (gPressedRef.current && e.key === 't') {
        gPressedRef.current = false;
        navigate('/');
        return;
      }
      if (gPressedRef.current && e.key === 'm') {
        gPressedRef.current = false;
        navigate('/members');
        return;
      }
      if (e.key === 'n') {
        e.preventDefault();
        openMemberForm(null);
        return;
      }
      if (e.key === 'p') {
        e.preventDefault();
        openMarkPaid();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, openMarkPaid, openMemberForm]);

  const { data: membersData } = useQuery({
    queryKey: ['members'],
    queryFn: () => apiFetch<{ members: SearchMember[] }>('/api/members'),
    staleTime: 30_000,
  });

  const { data: todayData } = useQuery({
    queryKey: ['today'],
    queryFn: () =>
      apiFetch<{
        emailState: string;
        emailsFailedTotal: number;
        whatsappPendingCount: number;
        unclosedDays: string[];
        jobStatus: { lastDailyRun: { run_date: string; status: string } | null };
      }>('/api/today'),
    staleTime: 30_000,
  });

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const digits = q.replace(/\D/g, '');
    return (membersData?.members ?? [])
      .filter((m) => {
        if (m.full_name.toLowerCase().includes(q)) return true;
        if (m.member_code.toLowerCase().includes(q)) return true;
        if (digits && m.phone) {
          const pd = m.phone.replace(/\D/g, '');
          const ld = pd.startsWith('92') ? '0' + pd.slice(2) : pd;
          if (pd.includes(digits) || ld.includes(digits)) return true;
        }
        return false;
      })
      .slice(0, 8);
  }, [membersData?.members, searchQuery]);

  const notifications = useMemo(() => {
    const items: Array<{ id: string; text: string; actionLabel: string; to: string }> = [];
    if (todayData?.emailState === 'needs_app_password') {
      items.push({
        id: 'app-pass',
        text: 'Gmail needs a special App Password before it can send.',
        actionLabel: 'Fix email',
        to: '/settings#email',
      });
    }
    if ((todayData?.emailsFailedTotal ?? 0) > 0) {
      items.push({
        id: 'failed-emails',
        text: `${todayData?.emailsFailedTotal} emails failed to send.`,
        actionLabel: 'Open emails',
        to: '/messages?tab=emails',
      });
    }
    if ((todayData?.unclosedDays.length ?? 0) > 0) {
      items.push({
        id: 'unclosed',
        text: `${todayData?.unclosedDays.length} previous day(s) not closed yet.`,
        actionLabel: 'Daily Close',
        to: `/close?date=${todayData?.unclosedDays[0]}`,
      });
    }
    if ((todayData?.whatsappPendingCount ?? 0) > 0) {
      items.push({
        id: 'wa',
        text: `${todayData?.whatsappPendingCount} WhatsApp messages waiting to send.`,
        actionLabel: 'Open queue',
        to: '/messages',
      });
    }
    if (!todayData?.jobStatus?.lastDailyRun || todayData.jobStatus.lastDailyRun.run_date < todayStr) {
      items.push({
        id: 'job',
        text: 'Daily check has not run for today yet.',
        actionLabel: 'Check Today',
        to: '/',
      });
    }
    return items;
  }, [todayData, todayStr]);

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    qc.clear();
    setUser(null);
    navigate('/login');
  };

  const navItems = [
    { to: '/', label: 'Today', icon: House, tour: 'tour-today' },
    { to: '/members', label: 'Members', icon: Users, tour: undefined },
    { to: '/messages', label: 'Messages', icon: ChatCircleText, tour: 'tour-whatsapp' },
    { to: '/payments', label: 'Payments', icon: CurrencyCircleDollar, tour: undefined },
    { to: '/close', label: 'Daily Close', icon: CalendarCheck, tour: 'tour-close' },
    { to: '/reports', label: 'Reports', icon: ChartBar, tour: undefined },
    ...(featureAttendance ? [{ to: '/attendance', label: 'Attendance', icon: Fingerprint, tour: undefined }] : []),
  ];

  const bottomNavItems = [
    { to: '/guide', label: 'Guide', icon: BookOpen, tour: 'tour-guide' },
    { to: '/settings', label: 'Settings', icon: GearSix, tour: undefined },
  ];

  return (
    <div className="min-h-dvh bg-[#050505] text-[#F4F4F0] md:p-4">
      {devDateOverride ? (
        <div className="no-print mb-2 md:mb-3 rounded-full bg-[#FF5A1F] text-[#0E0E0E] px-4 py-1.5 text-center text-[13px] font-medium">
          Time travel active: showing {formatHuman(devDateOverride)}
        </div>
      ) : null}

      <div className="min-h-[calc(100dvh-0px)] md:min-h-[calc(100dvh-32px)] bg-[#0B0B0B] md:rounded-[36px] md:border md:border-white/[0.08] flex">
        {/* Desktop slim left icon rail */}
        <aside
          onMouseEnter={() => setRailExpanded(true)}
          onMouseLeave={() => setRailExpanded(false)}
          className={`no-print hidden md:flex flex-col justify-between shrink-0 border-r border-white/[0.08] py-6 px-3 transition-[width] duration-300 ease-out z-30 ${
            railExpanded ? 'w-[216px]' : 'w-[76px]'
          }`}
        >
          <div className="space-y-6">
            <Link
              to="/"
              className="flex items-center gap-3 px-2 py-1"
              aria-label="Fitness Freaks home"
            >
              <div className="h-10 w-10 rounded-full bg-[#1A1A1A] border border-white/10 flex items-center justify-center shrink-0">
                <span className="font-display text-[14px] font-extrabold text-[#E6FF3F]">FF</span>
              </div>
              {railExpanded ? (
                <span className="font-display text-[15px] font-bold tracking-tight text-[#F4F4F0] whitespace-nowrap">
                  Fitness Freaks
                </span>
              ) : null}
            </Link>

            <nav className="space-y-1.5" aria-label="Main navigation">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    data-tour={item.tour}
                    className={({ isActive }) =>
                      `flex items-center gap-3.5 min-h-[48px] rounded-full px-1.5 transition-colors whitespace-nowrap ${
                        isActive ? 'text-[#F4F4F0]' : 'text-[#A8A8A2] hover:text-[#F4F4F0]'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span
                          className={`h-11 w-11 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                            isActive ? 'bg-[#E6FF3F] text-[#0E0E0E]' : 'bg-transparent hover:bg-white/5'
                          }`}
                        >
                          <Icon weight={isActive ? 'regular' : 'light'} size={22} />
                        </span>
                        {railExpanded ? (
                          <span className={`text-[14px] font-medium ${isActive ? 'text-[#E6FF3F]' : ''}`}>
                            {item.label}
                          </span>
                        ) : null}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </nav>
          </div>

          <div className="space-y-1.5">
            {bottomNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  data-tour={item.tour}
                  className={({ isActive }) =>
                    `flex items-center gap-3.5 min-h-[48px] rounded-full px-1.5 transition-colors whitespace-nowrap ${
                      isActive ? 'text-[#F4F4F0]' : 'text-[#A8A8A2] hover:text-[#F4F4F0]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        className={`h-11 w-11 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                          isActive ? 'bg-[#E6FF3F] text-[#0E0E0E]' : 'hover:bg-white/5'
                        }`}
                      >
                        <Icon weight={isActive ? 'regular' : 'light'} size={22} />
                      </span>
                      {railExpanded ? <span className="text-[14px] font-medium">{item.label}</span> : null}
                    </>
                  )}
                </NavLink>
              );
            })}

            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign out"
              className="w-full flex items-center gap-3.5 min-h-[48px] rounded-full px-1.5 text-[#A8A8A2] hover:text-[#FF3B1F] transition-colors whitespace-nowrap"
            >
              <span className="h-11 w-11 rounded-full flex items-center justify-center shrink-0 hover:bg-white/5">
                <SignOut weight="light" size={22} />
              </span>
              {railExpanded ? <span className="text-[14px] font-medium">Sign out</span> : null}
            </button>
          </div>
        </aside>

        {/* Main column */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Top bar */}
          <header
            ref={headerRef}
            className="no-print sticky top-0 z-20 backdrop-blur-md bg-[#0B0B0B]/88 border-b border-white/[0.08] md:rounded-tr-[36px] px-3.5 sm:px-8 py-2.5 sm:py-3.5 flex items-center justify-between gap-2.5 sm:gap-3"
          >
            {/* Search pill */}
            <div className="relative flex-1 min-w-0 max-w-[380px]">
              <MagnifyingGlass
                weight="light"
                size={18}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#A8A8A2] pointer-events-none"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder="Search members (/)"
                aria-label="Search members"
                className="w-full min-h-[42px] sm:min-h-[44px] rounded-full bg-[#161615] border border-white/[0.08] pl-10 pr-4 text-[14px] text-[#F4F4F0] placeholder:text-[#6F6F6A] focus:border-[#E6FF3F] focus:outline-none"
              />
              {searchOpen && searchQuery.trim() ? (
                <div
                  data-lenis-prevent
                  className="ff-dropdown-pop fixed inset-x-3 top-[64px] sm:absolute sm:inset-x-auto sm:left-0 sm:right-0 sm:top-full sm:mt-2 rounded-[24px] bg-[#161615] border border-white/15 p-2 shadow-2xl z-50 max-h-[360px] overflow-y-auto"
                >
                  {searchResults.length === 0 ? (
                    <p className="p-4 text-[14px] text-[#A8A8A2]">No matching members.</p>
                  ) : (
                    searchResults.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSearchOpen(false);
                          setSearchQuery('');
                          navigate(`/members/${m.id}`);
                        }}
                        className="w-full flex items-center justify-between gap-3 rounded-2xl p-2.5 text-left hover:bg-white/5 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar memberId={m.id} memberCode={m.member_code} name={m.full_name} hasPhoto={m.has_photo} size={36} />
                          <div className="min-w-0">
                            <p className="text-[14px] font-medium text-[#F4F4F0] truncate">{m.full_name}</p>
                            <p className="text-[13px] text-[#A8A8A2] truncate">
                              {m.member_code} {m.phone ? `· ${formatPhoneLocal(m.phone)}` : ''}
                            </p>
                          </div>
                        </div>
                        <StatusPill status={m.derived.derivedStatus} daysLate={m.derived.daysLate} />
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <div className="hidden lg:flex items-center gap-2 text-[14px] text-[#A8A8A2] pr-2 whitespace-nowrap">
                <span>{formatShortDate(todayStr)}</span>
                <span aria-hidden="true">·</span>
                <span className="font-num">{pkTime}</span>
              </div>

              {!isInstalled && isInstallable ? (
                <Button variant="secondary" size="sm" onClick={install} icon={<DownloadSimple weight="light" size={16} />}>
                  <span className="hidden sm:inline">Install app</span>
                </Button>
              ) : !isInstalled && isIOS ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setIosGuideOpen(true)}
                  icon={<DownloadSimple weight="light" size={16} />}
                >
                  <span className="hidden sm:inline">Install</span>
                </Button>
              ) : null}

              <a
                href="https://mail.google.com/mail/u/?authuser=fitnessfreakspak@gmail.com"
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex items-center gap-2 min-h-[44px] rounded-full bg-[#1A1A1A] border border-white/10 px-4 py-2 text-[14px] font-medium text-[#F4F4F0] hover:bg-[#242424] whitespace-nowrap shrink-0 transition-colors"
              >
                <EnvelopeSimple weight="light" size={18} />
                <span>Open inbox</span>
              </a>

              <span className="hidden md:inline-flex">
                <Button
                  variant="primary"
                  size="sm"
                  data-tour="tour-mark-paid"
                  onClick={() => openMarkPaid()}
                >
                  Mark paid
                </Button>
              </span>

              {/* Notification Bell */}
              <div className="relative">
                <button
                  type="button"
                  aria-label="Notifications"
                  onClick={() => {
                    setBellOpen((o) => !o);
                    setUserMenuOpen(false);
                  }}
                  className="relative min-h-[44px] min-w-[44px] rounded-full bg-[#161615] border border-white/[0.08] flex items-center justify-center text-[#F4F4F0] hover:bg-[#242424]"
                >
                  <Bell weight="light" size={20} />
                  {notifications.length > 0 ? (
                    <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-[#FF5A1F]" />
                  ) : null}
                </button>

                {bellOpen ? (
                  <div className="ff-dropdown-pop fixed inset-x-3 top-[64px] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[320px] rounded-[24px] bg-[#161615] border border-white/15 p-4 shadow-2xl z-50 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[14px] font-medium text-[#F4F4F0]">Alerts</span>
                      <button
                        type="button"
                        onClick={() => setBellOpen(false)}
                        aria-label="Close alerts"
                        className="min-h-[36px] min-w-[36px] rounded-full flex items-center justify-center text-[#A8A8A2] hover:text-white"
                      >
                        <X size={16} />
                      </button>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="text-[14px] text-[#A8A8A2]">Everything is clear.</p>
                    ) : (
                      <div className="space-y-2.5 max-h-[60dvh] overflow-y-auto">
                        {notifications.map((n) => (
                          <div key={n.id} className="rounded-2xl bg-[#1F1F1D] p-3 space-y-2">
                            <p className="text-[14px] text-[#F4F4F0]">{n.text}</p>
                            <Link
                              to={n.to}
                              onClick={() => setBellOpen(false)}
                              className="inline-block text-[13px] font-medium text-[#E6FF3F] hover:underline"
                            >
                              {n.actionLabel}
                            </Link>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>

              {/* User Avatar Menu */}
              <div className="relative">
                <button
                  type="button"
                  aria-label="Account menu"
                  onClick={() => {
                    setUserMenuOpen((o) => !o);
                    setBellOpen(false);
                  }}
                  className="rounded-full active:scale-95 transition-transform"
                >
                  <Avatar name={user.full_name} size={40} />
                </button>
                {userMenuOpen ? (
                  <div className="ff-dropdown-pop fixed right-3 top-[64px] sm:absolute sm:right-0 sm:top-full sm:mt-2 w-[236px] rounded-[24px] bg-[#161615] border border-white/15 p-3 shadow-2xl z-50 space-y-1">
                    <div className="px-3 py-2 border-b border-white/[0.08]">
                      <p className="text-[14px] font-medium text-[#F4F4F0]">{user.full_name}</p>
                      <p className="text-[13px] text-[#A8A8A2] capitalize">{user.role}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        openDeviceGuide();
                      }}
                      className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[14px] text-[#F4F4F0] hover:bg-white/5"
                    >
                      <DeviceMobile weight="light" size={18} />
                      <span>New-device guide</span>
                    </button>
                    <Link
                      to="/activity"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[14px] text-[#F4F4F0] hover:bg-white/5"
                    >
                      <ClockCounterClockwise weight="light" size={18} />
                      <span>Activity log</span>
                    </Link>
                    <Link
                      to="/settings#team"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[14px] text-[#F4F4F0] hover:bg-white/5"
                    >
                      <GearSix weight="light" size={18} />
                      <span>Change password</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        setShortcutsOpen(true);
                      }}
                      className="hidden sm:flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[14px] text-[#F4F4F0] hover:bg-white/5"
                    >
                      <span>Keyboard shortcuts</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[14px] text-[#FF5A1F] hover:bg-white/5"
                    >
                      <SignOut weight="light" size={18} />
                      <span>Sign out</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </header>

          {/* Main page viewport */}
          <main className="flex-1 px-3.5 sm:px-8 pt-4 sm:pt-6 pb-28 md:pb-12 max-w-[1440px] w-full mx-auto">
            {children}
          </main>
        </div>
      </div>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Mobile navigation"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0E0E0E]/95 backdrop-blur-md border-t border-white/10 px-1.5 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 items-center h-16">
          <NavLink
            to="/"
            end
            data-tour="tour-today"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium whitespace-nowrap transition-colors ${
                isActive ? 'text-[#E6FF3F]' : 'text-[#A8A8A2]'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <House weight={isActive ? 'fill' : 'light'} size={22} className={isActive ? 'scale-105 transition-transform' : 'transition-transform'} />
                <span className="mt-0.5">Today</span>
              </>
            )}
          </NavLink>
          <NavLink
            to="/members"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium whitespace-nowrap transition-colors ${
                isActive ? 'text-[#E6FF3F]' : 'text-[#A8A8A2]'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Users weight={isActive ? 'fill' : 'light'} size={22} className={isActive ? 'scale-105 transition-transform' : 'transition-transform'} />
                <span className="mt-0.5">Members</span>
              </>
            )}
          </NavLink>

          <div className="flex justify-center -mt-6">
            <button
              type="button"
              onClick={() => openMarkPaid()}
              aria-label="Mark paid"
              data-tour="tour-mark-paid"
              className="h-14 w-14 rounded-full bg-[#E6FF3F] text-[#0E0E0E] flex items-center justify-center shadow-[0_8px_24px_rgba(230,255,63,0.28)] active:scale-92 transition-transform"
            >
              <Plus weight="bold" size={24} />
            </button>
          </div>

          <NavLink
            to="/messages"
            data-tour="tour-whatsapp"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium whitespace-nowrap transition-colors ${
                isActive ? 'text-[#E6FF3F]' : 'text-[#A8A8A2]'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <ChatCircleText weight={isActive ? 'fill' : 'light'} size={22} className={isActive ? 'scale-105 transition-transform' : 'transition-transform'} />
                <span className="mt-0.5">Messages</span>
              </>
            )}
          </NavLink>

          <button
            type="button"
            data-tour="tour-close"
            onClick={() => setMoreSheetOpen(true)}
            className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium whitespace-nowrap transition-colors ${
              ['/payments', '/close', '/reports', '/activity', '/guide', '/settings', '/members/import', '/attendance'].includes(location.pathname)
                ? 'text-[#E6FF3F]'
                : 'text-[#A8A8A2]'
            }`}
          >
            <List weight="light" size={22} />
            <span className="mt-0.5">More</span>
          </button>
        </div>
      </nav>

      {/* Mobile More sheet */}
      <Drawer open={moreSheetOpen} onClose={() => setMoreSheetOpen(false)} title="More">
        <div className="space-y-2">
          {[
            { to: '/payments', label: 'Payments', icon: CurrencyCircleDollar },
            { to: '/close', label: 'Daily Close', icon: CalendarCheck },
            { to: '/reports', label: 'Reports', icon: ChartBar },
            ...(featureAttendance ? [{ to: '/attendance', label: 'Attendance', icon: Fingerprint }] : []),
            { to: '/activity', label: 'Activity log', icon: ClockCounterClockwise },
            { to: '/guide', label: 'How it works', icon: BookOpen },
            { to: '/settings', label: 'Settings', icon: GearSix },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMoreSheetOpen(false)}
                className="flex items-center gap-3.5 min-h-[52px] rounded-2xl bg-[#1A1A1A] border border-white/[0.05] px-4 text-[16px] text-[#F4F4F0] active:scale-[0.98] transition-transform"
              >
                <Icon weight="light" size={22} className="text-[#E6FF3F]" />
                <span>{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setMoreSheetOpen(false);
              openDeviceGuide();
            }}
            className="w-full flex items-center gap-3.5 min-h-[52px] rounded-2xl bg-[#1A1A1A] border border-white/[0.05] px-4 text-left text-[16px] text-[#F4F4F0] active:scale-[0.98] transition-transform"
          >
            <DeviceMobile weight="light" size={22} className="text-[#E6FF3F]" />
            <span>New-device guide</span>
          </button>
          <a
            href="https://mail.google.com/mail/u/?authuser=fitnessfreakspak@gmail.com"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3.5 min-h-[52px] rounded-2xl bg-[#1A1A1A] border border-white/[0.05] px-4 text-[16px] text-[#F4F4F0] active:scale-[0.98] transition-transform"
          >
            <EnvelopeSimple weight="light" size={22} className="text-[#A8A8A2]" />
            <span>Open gym inbox</span>
          </a>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3.5 min-h-[52px] rounded-2xl bg-[#260B08] px-4 text-[16px] text-[#FF5A1F] active:scale-[0.98] transition-transform"
          >
            <SignOut weight="light" size={22} />
            <span>Sign out</span>
          </button>
        </div>
      </Drawer>

      {/* Keyboard shortcuts dialog */}
      <Dialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="Keyboard shortcuts">
        <div className="space-y-2.5 text-[14px]">
          {[
            ['/', 'Focus member search'],
            ['p', 'Open Mark paid'],
            ['n', 'Add a new member'],
            ['g then t', 'Go to Today'],
            ['g then m', 'Go to Members'],
            ['?', 'Show this list'],
          ].map(([k, desc]) => (
            <div key={k} className="flex items-center justify-between py-1.5 border-b border-white/[0.06]">
              <span className="text-[#A8A8A2]">{desc}</span>
              <kbd className="rounded-lg bg-[#1A1A1A] border border-white/10 px-2.5 py-1 font-num text-[13px] text-[#E6FF3F]">
                {k}
              </kbd>
            </div>
          ))}
        </div>
      </Dialog>

      {/* iOS install guide */}
      <Dialog open={iosGuideOpen} onClose={() => setIosGuideOpen(false)} title="Add to Home Screen">
        <p className="text-[15px] text-[#A8A8A2] leading-relaxed">
          1. Tap the Share button in Safari.<br />
          2. Scroll down and tap Add to Home Screen.
        </p>
      </Dialog>

      {/* Offline indicator */}
      {!isOnline ? (
        <div className="fixed bottom-20 md:bottom-5 left-4 z-50 rounded-full bg-[#FF5A1F] px-4 py-2 text-[13px] font-medium text-[#0E0E0E] shadow-lg">
          You are offline. Reconnect to save changes.
        </div>
      ) : null}
    </div>
  );
};
