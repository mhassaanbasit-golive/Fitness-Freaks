import React, { useMemo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useGSAP } from '@gsap/react';
import {
  ArrowUpRight,
  CheckCircle,
  Circle,
  EnvelopeSimple,
  Fingerprint,
  Play,
  Warning,
  WhatsappLogo,
} from '@phosphor-icons/react';
import { apiFetch } from '../lib/api';
import {
  formatCount,
  formatPhoneLocal,
  formatPKDateTime,
  formatRs,
  formatShortDate,
  formatWeekday,
} from '../lib/format';
import { gsap, shouldReduceMotion } from '../motion/gsap';
import { CountUp } from '../motion/CountUp';
import { EqualizerBars } from '../motion/EqualizerBars';
import { SplitHeadline } from '../motion/SplitHeadline';
import { usePortal } from '../components/PortalContext';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, ErrorState, ProgressBar, ProgressRing, RevenueBars, Skeleton } from '../components/ui/Feedback';
import { StatusPill, type DerivedStatus } from '../components/ui/StatusPill';
import { useToast } from '../components/ui/Toast';

interface TodayMember {
  id: string;
  member_code: string;
  full_name: string;
  phone: string | null;
  has_photo: boolean;
  derived: {
    derivedStatus: DerivedStatus;
    daysLate: number;
    daysUntilNextDue: number | null;
    isPartial: boolean;
    balance: number;
    nextDueDate: string | null;
    nextDueAmount: number;
  };
  msgStats: {
    totalSent: number;
    sentLast30Days: number;
    lastMessageDate: string | null;
  };
}

interface TodayResponse {
  today: string;
  collectedToday: number;
  collectedThisMonth: number;
  collectedLastMonth: number;
  totalOwed: number;
  overdueCount: number;
  overdueMembers: TodayMember[];
  dueTodayMembers: TodayMember[];
  dueSoonMembers: TodayMember[];
  dueSoon7Count: number;
  dueSoon7Amount: number;
  paidTodayMembers: TodayMember[];
  activeCount: number;
  frozenCount: number;
  inactiveCount: number;
  totalMembers: number;
  whatsappPendingCount: number;
  whatsappSentToday: number;
  emailsSentToday: number;
  emailsFailedToday: number;
  emailsFailedTotal: number;
  emailsQueued: number;
  revenueByMonth: Array<{ month: string; label: string; amount: number }>;
  revenueByMethod: Record<'cash' | 'easypaisa' | 'jazzcash' | 'bank' | 'other', number>;
  todayClose: { id: string; closed_by: string; closed_at: string; collected_amount: number } | null;
  unclosedDays: string[];
  jobStatus: {
    lastDailyRun: { status: string; run_date: string; finished_at: string | null; sent: number; failed: number } | null;
    lastWeeklyReport: { id: string; period_to: string; status: string; sent_at: string | null } | null;
  };
  emailState: 'ok' | 'needs_app_password';
  featureAttendance: boolean;
  recentActivity: Array<{ id: string; user_name: string | null; action: string; summary: string; created_at: string }>;
}

export const TodayPage: React.FC = () => {
  const { openMarkPaid, featureAttendance } = usePortal();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const gridRef = useRef<HTMLDivElement>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['today'],
    queryFn: () => apiFetch<TodayResponse>('/api/today'),
  });

  const { data: attendanceData } = useQuery({
    queryKey: ['attendance', data?.today],
    queryFn: () =>
      apiFetch<{
        todayCheckins: number;
        unpaidCheckedInCount: number;
      }>(`/api/attendance?date=${data?.today}`),
    enabled: Boolean(featureAttendance && data?.today),
  });

  useGSAP(
    () => {
      if (isLoading || !data || shouldReduceMotion()) return;
      const cards = gridRef.current?.querySelectorAll('.bento-block');
      if (!cards || cards.length === 0) return;
      gsap.from(cards, {
        y: 16,
        opacity: 0,
        duration: 0.48,
        stagger: 0.04,
        ease: 'expo.out',
        clearProps: 'transform,opacity',
      });
    },
    { dependencies: [isLoading], scope: gridRef }
  );

  const runDailyMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ planned: number; sent: number; failed: number }>('/api/messages/run-daily', { method: 'POST' }),
    onSuccess: async (res) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['today'] }),
        qc.invalidateQueries({ queryKey: ['messages'] }),
      ]);
      showToast({
        message: `Checked today's messages: ${res.planned} planned, ${res.sent} emails sent.`,
        tone: 'success',
      });
    },
    onError: (err: Error) => {
      showToast({ message: err.message, tone: 'danger' });
    },
  });

  const checklist = useMemo(() => {
    if (!data) return [];
    const items: Array<{ id: string; label: string; done: boolean; to: string }> = [
      {
        id: 'wa',
        label:
          data.whatsappPendingCount > 0
            ? `Send ${data.whatsappPendingCount} WhatsApp message${data.whatsappPendingCount === 1 ? '' : 's'}`
            : 'All WhatsApp messages sent',
        done: data.whatsappPendingCount === 0,
        to: '/messages',
      },
      {
        id: 'overdue',
        label:
          data.overdueCount > 0
            ? `Check ${data.overdueCount} overdue member${data.overdueCount === 1 ? '' : 's'}`
            : 'No overdue members',
        done: data.overdueCount === 0,
        to: '/members?status=overdue',
      },
      {
        id: 'close',
        label: data.todayClose ? `Today closed by ${data.todayClose.closed_by}` : "Close today's fees",
        done: Boolean(data.todayClose),
        to: '/close',
      },
    ];
    return items;
  }, [data]);

  const completedTasks = checklist.filter((i) => i.done).length;

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-24 w-full rounded-[28px]" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          <Skeleton className="h-44 rounded-[28px]" />
          <Skeleton className="h-44 rounded-[28px]" />
          <Skeleton className="h-44 rounded-[28px]" />
          <Skeleton className="h-44 rounded-[28px]" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Skeleton className="lg:col-span-7 h-80 rounded-[28px]" />
          <Skeleton className="lg:col-span-5 h-80 rounded-[28px]" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return <ErrorState message={(error as Error)?.message ?? 'Could not load Today.'} onRetry={() => refetch()} />;
  }

  const last6Months = data.revenueByMonth.slice(-6);
  const methodTotal = Object.values(data.revenueByMethod).reduce((a, b) => a + b, 0);

  return (
    <div ref={gridRef} className="space-y-6">
      {/* Unclosed previous days warning */}
      {data.unclosedDays.length > 0 ? (
        <div className="bento-block flex flex-wrap items-center justify-between gap-4 rounded-[24px] bg-[#1A120A] border border-[#FF5A1F]/40 px-5 py-4">
          <div className="flex items-center gap-3">
            <Warning weight="light" size={22} className="text-[#FF5A1F] shrink-0" />
            <p className="text-[15px] text-[#F4F4F0]">
              {formatShortDate(data.unclosedDays[0])} was not closed yet
              {data.unclosedDays.length > 1 ? ` (+${data.unclosedDays.length - 1} more)` : ''}.
            </p>
          </div>
          <Link to={`/close?date=${data.unclosedDays[0]}`}>
            <Button variant="secondary" size="sm">
              Close it now
            </Button>
          </Link>
        </div>
      ) : null}

      {/* Email App Password banner */}
      {data.emailState === 'needs_app_password' ? (
        <div className="bento-block flex flex-wrap items-center justify-between gap-4 rounded-[24px] bg-[#260B08] border border-[#FF3B1F]/45 px-5 py-4">
          <div className="flex items-center gap-3">
            <EnvelopeSimple weight="light" size={22} className="text-[#FF5A1F] shrink-0" />
            <p className="text-[15px] text-[#F4F4F0]">
              Email sending is paused. Paste a Gmail App Password in Settings to resume automatic emails.
            </p>
          </div>
          <Link to="/settings#email">
            <Button variant="primary" size="sm">
              Set App Password
            </Button>
          </Link>
        </div>
      ) : null}

      {/* Block A + Block B */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <Card variant="dark" className="bento-block lg:col-span-7 flex flex-col justify-between gap-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <SplitHeadline as="h1" className="text-[28px] sm:text-[38px] font-bold text-[#F4F4F0]">
                {formatWeekday(data.today)}
              </SplitHeadline>
              <p className="mt-3 text-[15px] text-[#A8A8A2]">
                {data.activeCount} active members · {data.frozenCount} frozen · {data.inactiveCount} inactive
              </p>
            </div>
            <div className="hidden sm:block w-[120px] shrink-0">
              <EqualizerBars count={24} height={48} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-white/[0.08]">
            <p className="text-[14px] text-[#A8A8A2]">
              {data.jobStatus.lastDailyRun?.run_date === data.today
                ? `Morning emails checked at ${formatPKDateTime(data.jobStatus.lastDailyRun.finished_at)}`
                : 'Daily reminder check has not run for today yet.'}
            </p>
            <div className="flex items-center gap-2.5">
              <Button variant="primary" size="md" magnetic onClick={() => openMarkPaid()}>
                Mark paid
              </Button>
              <Link to="/members">
                <Button variant="secondary" size="md">
                  Members
                </Button>
              </Link>
            </div>
          </div>
        </Card>

        <Card variant="raised" data-tour="tour-checklist" className="bento-block lg:col-span-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-[20px] font-bold text-[#F4F4F0]">Do these now</h2>
              <p className="text-[14px] text-[#A8A8A2] mt-1">Today's work in order</p>
            </div>
            <ProgressRing value={completedTasks} max={checklist.length || 3} size={68} strokeWidth={6} />
          </div>

          <div className="mt-5 space-y-2.5">
            {checklist.map((item) => (
              <Link
                key={item.id}
                to={item.to}
                className="flex items-center justify-between gap-3 rounded-2xl bg-[#121212] border border-white/[0.06] px-4 py-3 hover:border-white/20 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {item.done ? (
                    <CheckCircle weight="fill" size={20} className="text-[#E6FF3F] shrink-0" />
                  ) : (
                    <Circle weight="light" size={20} className="text-[#FF5A1F] shrink-0" />
                  )}
                  <span className={`text-[15px] truncate ${item.done ? 'text-[#A8A8A2] line-through' : 'text-[#F4F4F0]'}`}>
                    {item.label}
                  </span>
                </div>
                <ArrowUpRight weight="light" size={18} className="text-[#A8A8A2] shrink-0" />
              </Link>
            ))}
          </div>
        </Card>
      </div>

      {/* Block C — Four Hero Number Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        <Card variant="fire" className="bento-block">
          <p className="text-[14px] text-[#F4F4F0]/80">Collected today</p>
          <div className="mt-2.5 hero-num text-[32px] sm:text-[42px] text-[#F4F4F0]">
            <CountUp value={data.collectedToday} prefix="Rs" />
          </div>
          <p className="mt-2 text-[14px] text-[#A8A8A2]">
            {data.paidTodayMembers.length} payment{data.paidTodayMembers.length === 1 ? '' : 's'} recorded today
          </p>
        </Card>

        <Card
          variant="paper"
          onClick={() => navigate('/members?status=overdue')}
          className="bento-block cursor-pointer hover:translate-y-[-2px] active:scale-[0.99] transition-transform"
        >
          <p className="text-[14px] text-[#0E0E0E]/70 font-medium">Overdue</p>
          <div className="mt-2.5 hero-num text-[32px] sm:text-[42px] text-[#0E0E0E]">
            <CountUp value={data.totalOwed} prefix="Rs" prefixClassName="text-[#52524C]" />
          </div>
          <p className="mt-2 text-[14px] text-[#0E0E0E]/75">
            {data.overdueCount} member{data.overdueCount === 1 ? '' : 's'} late
          </p>
        </Card>

        <Card variant="dark" className="bento-block">
          <p className="text-[14px] text-[#A8A8A2]">This month</p>
          <div className="mt-2.5 hero-num text-[32px] sm:text-[42px] text-[#F4F4F0]">
            <CountUp value={data.collectedThisMonth} prefix="Rs" />
          </div>
          <div className="mt-3 space-y-1.5">
            <ProgressBar value={data.collectedThisMonth} max={Math.max(data.collectedLastMonth, data.collectedThisMonth, 5000)} />
            <p className="text-[13px] text-[#A8A8A2]">
              Last month: <span className="font-num">{formatRs(data.collectedLastMonth)}</span>
            </p>
          </div>
        </Card>

        <Card
          variant="dark"
          onClick={() => navigate('/members?status=due_soon')}
          className="bento-block cursor-pointer hover:border-white/20 active:scale-[0.99] transition-all"
        >
          <p className="text-[14px] text-[#A8A8A2]">Due in 7 days</p>
          <div className="mt-2.5 hero-num text-[32px] sm:text-[42px] text-[#E6FF3F]">
            <CountUp value={data.dueSoon7Count} />
          </div>
          <p className="mt-2 text-[14px] text-[#A8A8A2]">
            Expected <span className="font-num text-[#F4F4F0]">{formatRs(data.dueSoon7Amount)}</span>
          </p>
        </Card>
      </div>

      {/* Block D + Block E */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <Card variant="dark" data-tour="tour-overdue" className="bento-block lg:col-span-7">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="font-display text-[20px] font-bold text-[#F4F4F0]">Overdue members</h2>
              <p className="text-[14px] text-[#A8A8A2]">Oldest unpaid fees first</p>
            </div>
            <Link to="/members?status=overdue" className="text-[14px] font-medium text-[#E6FF3F] hover:underline">
              See all ({data.overdueCount})
            </Link>
          </div>

          {data.overdueMembers.length === 0 ? (
            <EmptyState title="Everyone is up to date." />
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {data.overdueMembers.slice(0, 8).map((m) => (
                <div key={m.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <Link to={`/members/${m.id}`} className="flex items-center gap-3 min-w-0 flex-1 group">
                    <Avatar
                      memberId={m.id}
                      memberCode={m.member_code}
                      name={m.full_name}
                      hasPhoto={m.has_photo}
                      size={44}
                    />
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium text-[#F4F4F0] group-hover:text-[#E6FF3F] truncate">
                        {m.full_name}
                      </p>
                      <p className="text-[13px] text-[#A8A8A2] truncate">
                        {formatPhoneLocal(m.phone)} · {m.msgStats.totalSent} reminder{m.msgStats.totalSent === 1 ? '' : 's'}
                      </p>
                    </div>
                  </Link>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-[56px] sm:pl-0">
                    <div className="sm:text-right">
                      <div className="font-num text-[15px] font-semibold text-[#F4F4F0]">
                        {formatRs(m.derived.balance)}
                      </div>
                      <StatusPill
                        status={m.derived.derivedStatus}
                        daysLate={m.derived.daysLate}
                        isPartial={m.derived.isPartial}
                      />
                    </div>
                    <Button variant="primary" size="sm" onClick={() => openMarkPaid(m.id)}>
                      Mark paid
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="lg:col-span-5 space-y-5">
          {/* Yellow WhatsApp CTA card */}
          <Card
            variant="yellow"
            data-tour="tour-whatsapp"
            onClick={() => navigate('/messages')}
            className="bento-block cursor-pointer group hover:brightness-[0.98] transition-all"
          >
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-[#0E0E0E]/75">
                  <WhatsappLogo weight="light" size={20} />
                  <span className="text-[14px] font-medium">WhatsApp queue</span>
                </div>
                <div className="mt-2 font-display text-[28px] font-extrabold text-[#0E0E0E]">
                  {data.whatsappPendingCount} ready to send
                </div>
                <p className="mt-1 text-[14px] text-[#0E0E0E]/75">
                  Tap to open queue and send from gym phone
                </p>
              </div>
              <span className="h-12 w-12 rounded-full bg-white text-[#0E0E0E] flex items-center justify-center shrink-0 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform">
                <ArrowUpRight weight="regular" size={22} />
              </span>
            </div>
          </Card>

          {/* Due soon & Due today */}
          <Card variant="dark" className="bento-block">
            <div className="flex items-center justify-between gap-4 mb-4">
              <h2 className="font-display text-[20px] font-bold text-[#F4F4F0]">Due in next 7 days</h2>
              <Link to="/members?status=due_soon" className="text-[14px] text-[#E6FF3F] hover:underline">
                View all
              </Link>
            </div>
            {data.dueSoonMembers.length === 0 ? (
              <EmptyState title="No fees due in the next 7 days." />
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {data.dueSoonMembers.slice(0, 6).map((m) => (
                  <div key={m.id} className="py-3 flex items-center justify-between gap-3">
                    <Link to={`/members/${m.id}`} className="flex items-center gap-3 min-w-0 flex-1">
                      <Avatar memberId={m.id} memberCode={m.member_code} name={m.full_name} hasPhoto={m.has_photo} size={38} />
                      <div className="min-w-0">
                        <p className="text-[15px] text-[#F4F4F0] truncate">{m.full_name}</p>
                        <p className="text-[13px] text-[#A8A8A2]">
                          Due {formatShortDate(m.derived.nextDueDate)}
                        </p>
                      </div>
                    </Link>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-num text-[14px] text-[#F4F4F0]">{formatRs(m.derived.nextDueAmount)}</span>
                      <Button variant="secondary" size="sm" onClick={() => openMarkPaid(m.id)}>
                        Pay
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Block F — Monthly bars + Method split + Paid today */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card variant="paper" className="bento-block lg:col-span-6">
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <h2 className="font-display text-[20px] font-bold text-[#0E0E0E]">Last 6 months</h2>
              <p className="text-[14px] text-[#0E0E0E]/70">Real payments collected per month</p>
            </div>
            <Link to="/reports" className="text-[14px] font-medium text-[#0E0E0E] underline">
              12-month view
            </Link>
          </div>
          <RevenueBars data={last6Months} />
        </Card>

        <Card variant="dark" className="bento-block lg:col-span-3 flex flex-col justify-between">
          <div>
            <h2 className="font-display text-[20px] font-bold text-[#F4F4F0]">By method</h2>
            <p className="text-[14px] text-[#A8A8A2] mt-1">This month</p>
          </div>
          <div className="mt-5 space-y-3">
            {(
              [
                ['cash', 'Cash'],
                ['easypaisa', 'Easypaisa'],
                ['jazzcash', 'JazzCash'],
                ['bank', 'Bank'],
                ['other', 'Other'],
              ] as const
            ).map(([k, label]) => {
              const val = data.revenueByMethod[k] ?? 0;
              const pct = methodTotal > 0 ? Math.round((val / methodTotal) * 100) : 0;
              return (
                <div key={k} className="space-y-1">
                  <div className="flex items-center justify-between text-[14px]">
                    <span className="text-[#A8A8A2]">{label}</span>
                    <span className="font-num text-[#F4F4F0]">{formatRs(val)}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                    <div className="h-full rounded-full bg-[#FF5A1F]" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <Card variant="dark" className="bento-block lg:col-span-3 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[20px] font-bold text-[#F4F4F0]">Paid today</h2>
              <Link to="/payments" className="text-[14px] text-[#E6FF3F] hover:underline">
                All
              </Link>
            </div>
            <p className="text-[14px] text-[#A8A8A2] mt-1">
              {data.paidTodayMembers.length} member{data.paidTodayMembers.length === 1 ? '' : 's'}
            </p>
          </div>

          {data.paidTodayMembers.length === 0 ? (
            <div className="py-8 text-[14px] text-[#6F6F6A]">No payments recorded today yet.</div>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2.5">
              {data.paidTodayMembers.slice(0, 8).map((m) => (
                <Link
                  key={m.id}
                  to={`/members/${m.id}`}
                  title={m.full_name}
                  className="group flex items-center gap-2 rounded-2xl bg-[#1A1A1A] border border-white/[0.08] pr-3 p-1 hover:border-[#E6FF3F]/50 transition-colors"
                >
                  <Avatar
                    memberId={m.id}
                    memberCode={m.member_code}
                    name={m.full_name}
                    hasPhoto={m.has_photo}
                    size={36}
                    rounded="square"
                  />
                  <span className="text-[13px] text-[#F4F4F0] group-hover:text-[#E6FF3F]">
                    {m.full_name.split(' ')[0]}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Block G — Messages strip */}
      <Card variant="raised" className="bento-block flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-4 sm:gap-6 w-full sm:w-auto">
          <div>
            <p className="text-[13px] text-[#A8A8A2]">Emails sent today</p>
            <p className="font-num text-[22px] sm:text-[24px] font-semibold text-[#F4F4F0]">{formatCount(data.emailsSentToday)}</p>
          </div>
          <div className="h-8 w-px bg-white/10 hidden sm:block" />
          <div>
            <p className="text-[13px] text-[#A8A8A2]">WhatsApp sent today</p>
            <p className="font-num text-[22px] sm:text-[24px] font-semibold text-[#F4F4F0]">{formatCount(data.whatsappSentToday)}</p>
          </div>
          <div className="h-8 w-px bg-white/10 hidden sm:block" />
          <div>
            <p className="text-[13px] text-[#A8A8A2]">WhatsApp waiting</p>
            <p className="font-num text-[22px] sm:text-[24px] font-semibold text-[#E6FF3F]">
              {formatCount(data.whatsappPendingCount)}
            </p>
          </div>
          {data.emailsFailedTotal > 0 ? (
            <>
              <div className="h-8 w-px bg-white/10 hidden sm:block" />
              <div>
                <p className="text-[13px] text-[#FF8A1F]">Failed emails</p>
                <p className="font-num text-[22px] sm:text-[24px] font-semibold text-[#FF3B1F]">
                  {formatCount(data.emailsFailedTotal)}
                </p>
              </div>
            </>
          ) : null}
        </div>

        <Button
          variant="secondary"
          size="md"
          className="w-full sm:w-auto"
          loading={runDailyMutation.isPending}
          onClick={() => runDailyMutation.mutate()}
          icon={<Play weight="light" size={18} />}
        >
          Run today's check now
        </Button>
      </Card>

      {/* Block H — Activity & Optional Attendance */}
      <div className={`grid grid-cols-1 ${featureAttendance ? 'lg:grid-cols-12' : ''} gap-5`}>
        <Card variant="dark" className={`bento-block ${featureAttendance ? 'lg:col-span-8' : ''}`}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-[20px] font-bold text-[#F4F4F0]">Recent activity</h2>
            <Link to="/activity" className="text-[14px] text-[#E6FF3F] hover:underline">
              Full log
            </Link>
          </div>
          {data.recentActivity.length === 0 ? (
            <EmptyState title="No recent activity yet." />
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {data.recentActivity.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar name={item.user_name || 'System'} size={34} />
                    <p className="text-[14px] text-[#F4F4F0] truncate">{item.summary}</p>
                  </div>
                  <span className="text-[13px] text-[#6F6F6A] shrink-0">{formatPKDateTime(item.created_at)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>

        {featureAttendance ? (
          <Card variant="dark" className="bento-block lg:col-span-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-[#E6FF3F]">
                <Fingerprint weight="light" size={20} />
                <h2 className="font-display text-[20px] font-bold text-[#F4F4F0]">Check-ins today</h2>
              </div>
              <div className="mt-4 hero-num text-[44px] text-[#F4F4F0]">
                <CountUp value={attendanceData?.todayCheckins ?? 0} />
              </div>
              <p className="mt-2 text-[14px] text-[#A8A8A2]">
                {(attendanceData?.unpaidCheckedInCount ?? 0) > 0
                  ? `${attendanceData?.unpaidCheckedInCount} checked in with overdue fees`
                  : 'All checked-in members are clear'}
              </p>
            </div>
            <Link to="/attendance" className="mt-5 inline-block">
              <Button variant="secondary" size="sm">
                Open Attendance
              </Button>
            </Link>
          </Card>
        ) : null}
      </div>
    </div>
  );
};
