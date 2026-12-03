import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DownloadSimple, EnvelopeSimple, Printer, Sparkle } from '@phosphor-icons/react';
import { apiFetch } from '../lib/api';
import { formatHuman, formatRs } from '../lib/format';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Tabs } from '../components/ui/Controls';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/Feedback';
import { useToast } from '../components/ui/Toast';

interface ReportSummaryItem {
  id: string;
  kind: string;
  period_from: string;
  period_to: string;
  status: string;
  sent_to: string | null;
  sent_at: string | null;
  subject: string | null;
  summary: {
    collectedThisWeek?: number;
    collectedPrevWeek?: number;
    membersWhoPaid?: number;
    activeMembersCount?: number;
    membersOverdueCount?: number;
    totalOwedNow?: number;
    byMethod?: Record<string, number>;
    payments?: Array<{ id: string; paidOn: string; memberName: string; memberCode: string; amount: number; method: string; recordedBy: string }>;
    overdueList?: Array<{ memberId: string; memberCode: string; memberName: string; daysLate: number; balance: number }>;
    messagesSummary?: { emailsSent: number; emailsFailed: number; whatsappSent: number; whatsappSkippedOrExpired: number };
    dailyCloses?: Array<{ date: string; closed: boolean }>;
    // legacy snake_case fallback fields if any exist
    collected?: number;
    collected_prev_week?: number;
    by_method?: Record<string, number>;
    active_count?: number;
    overdue_count?: number;
    overdue_amount?: number;
  } | null;
}

interface MonthlyRow {
  month: string;
  label: string;
  collected: number;
  membersPaid: number;
  avgDaysLate: number;
  overdueAtMonthEnd: number;
  messagesSent: number;
}

export const ReportsPage: React.FC = () => {
  const [tab, setTab] = useState<'weekly' | 'monthly' | 'exports'>('weekly');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const qc = useQueryClient();
  const { showToast } = useToast();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['reports'],
    queryFn: () => apiFetch<{ reports: ReportSummaryItem[] }>('/api/reports'),
  });

  const { data: monthlyData } = useQuery({
    queryKey: ['reports', 'monthly'],
    queryFn: () => apiFetch<{ months: MonthlyRow[] }>('/api/reports/monthly'),
    enabled: tab === 'monthly',
  });

  useEffect(() => {
    if (!selectedId && data?.reports && data.reports.length > 0) {
      setSelectedId(data.reports[0].id);
    }
  }, [data?.reports, selectedId]);

  const generateMutation = useMutation({
    mutationFn: () => apiFetch<{ reportId: string; status: string }>('/api/reports/weekly/generate', { method: 'POST' }),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['reports'] });
      setSelectedId(res.reportId);
      showToast({
        message: res.status === 'sent' ? 'Weekly report generated and emailed.' : 'Weekly report generated.',
        tone: 'success',
      });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const resendMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/reports/${id}/send`, { method: 'POST' }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['reports'] });
      showToast({ message: 'Weekly report emailed.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const selected = data?.reports.find((r) => r.id === selectedId) ?? data?.reports[0] ?? null;

  const downloadMonthlyCsv = () => {
    const months = monthlyData?.months ?? [];
    const lines = [
      ['Month', 'Collected PKR', 'Members Paid', 'Avg Days Late', 'Overdue At Month End', 'Messages Sent'].join(','),
      ...months.map((m) =>
        [
          `"${m.label}"`,
          m.collected,
          m.membersPaid,
          m.avgDaysLate,
          m.overdueAtMonthEnd,
          m.messagesSent,
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fitness-freaks-monthly-summary.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-14 w-64" />
        <Skeleton className="h-96 w-full rounded-[28px]" />
      </div>
    );
  }

  if (error || !data) {
    return <ErrorState message={(error as Error)?.message ?? 'Could not load reports.'} onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] sm:text-[36px] font-bold">Reports</h1>
          <p className="mt-1 text-[14px] text-[#A8A8A2]">
            Weekly Sunday summaries, 12-month collections, and CSV spreadsheets
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          magnetic
          className="w-full sm:w-auto"
          loading={generateMutation.isPending}
          onClick={() => generateMutation.mutate()}
          icon={<Sparkle weight="light" size={18} />}
        >
          Generate this week's report
        </Button>
      </div>

      <div className="no-print">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'weekly', label: 'Weekly reports', count: data.reports.length },
            { value: 'monthly', label: 'Monthly' },
            { value: 'exports', label: 'Exports' },
          ]}
        />
      </div>

      {/* Tab 1: Weekly reports */}
      {tab === 'weekly' ? (
        data.reports.length === 0 ? (
          <Card variant="dark">
            <EmptyState
              title="No weekly reports generated yet."
              actionLabel="Generate this week's report now"
              onAction={() => generateMutation.mutate()}
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <Card variant="dark" className="no-print lg:col-span-4 space-y-2 p-4">
              {data.reports.map((r) => {
                const active = r.id === selected?.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    className={`w-full text-left rounded-2xl p-4 transition-colors border ${
                      active
                        ? 'bg-[#1A1A1A] border-[#E6FF3F]/60 text-[#F4F4F0]'
                        : 'bg-transparent border-transparent hover:bg-white/[0.04] text-[#A8A8A2]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[15px] font-medium text-[#F4F4F0]">
                        {formatHuman(r.period_from)} – {formatHuman(r.period_to)}
                      </span>
                      <span
                        className={`text-[13px] capitalize ${
                          r.status === 'sent' ? 'text-[#E6FF3F]' : 'text-[#FF8A1F]'
                        }`}
                      >
                        {r.status}
                      </span>
                    </div>
                    {r.summary ? (
                      <p className="mt-1 font-num text-[14px] text-[#A8A8A2]">
                        PKR {Number(r.summary.collectedThisWeek ?? r.summary.collected ?? 0).toLocaleString('en-US')} collected
                      </p>
                    ) : null}
                  </button>
                );
              })}
            </Card>

            {selected && selected.summary ? (
              <Card variant="paper" className="print-paper lg:col-span-8 space-y-6">
                <div className="no-print flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-black/10">
                  <div className="text-[13px] text-[#0E0E0E]/70">
                    {selected.sent_to ? `Sent to ${selected.sent_to}` : 'Saved in portal'}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="paper"
                      size="sm"
                      loading={resendMutation.isPending}
                      onClick={() => resendMutation.mutate(selected.id)}
                      icon={<EnvelopeSimple weight="light" size={16} />}
                    >
                      Send again
                    </Button>
                    <a href={`/api/reports/${selected.id}/csv?kind=payments`} download>
                      <Button variant="paper" size="sm" icon={<DownloadSimple size={16} />}>
                        Payments CSV
                      </Button>
                    </a>
                    <a href={`/api/reports/${selected.id}/csv?kind=overdue`} download>
                      <Button variant="paper" size="sm" icon={<DownloadSimple size={16} />}>
                        Overdue CSV
                      </Button>
                    </a>
                    <Button variant="paper" size="sm" onClick={() => window.print()} icon={<Printer size={16} />}>
                      Print
                    </Button>
                  </div>
                </div>

                <div>
                  <h2 className="font-display text-[24px] font-bold text-[#0E0E0E]">
                    Fitness Freaks Weekly Report
                  </h2>
                  <p className="mt-1 text-[14px] text-[#0E0E0E]/70">
                    {formatHuman(selected.period_from)} to {formatHuman(selected.period_to)} · Currency: PKR
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="rounded-2xl bg-black/[0.05] p-4">
                    <p className="text-[13px] text-[#0E0E0E]/70">Collected</p>
                    <p className="mt-1 font-num text-[22px] font-semibold text-[#0E0E0E]">
                      PKR {Number(selected.summary.collectedThisWeek ?? selected.summary.collected ?? 0).toLocaleString('en-US')}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-black/[0.05] p-4">
                    <p className="text-[13px] text-[#0E0E0E]/70">Previous week</p>
                    <p className="mt-1 font-num text-[22px] font-semibold text-[#0E0E0E]">
                      PKR {Number(selected.summary.collectedPrevWeek ?? selected.summary.collected_prev_week ?? 0).toLocaleString('en-US')}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-black/[0.05] p-4">
                    <p className="text-[13px] text-[#0E0E0E]/70">Overdue</p>
                    <p className="mt-1 font-num text-[22px] font-semibold text-[#B3240B]">
                      {selected.summary.membersOverdueCount ?? selected.summary.overdue_count ?? 0} (PKR {Number(selected.summary.totalOwedNow ?? selected.summary.overdue_amount ?? 0).toLocaleString('en-US')})
                    </p>
                  </div>
                  <div className="rounded-2xl bg-black/[0.05] p-4">
                    <p className="text-[13px] text-[#0E0E0E]/70">Active members</p>
                    <p className="mt-1 font-num text-[22px] font-semibold text-[#0E0E0E]">
                      {selected.summary.activeMembersCount ?? selected.summary.active_count ?? 0}
                    </p>
                  </div>
                </div>

                <div>
                  <h3 className="text-[15px] font-semibold text-[#0E0E0E] mb-2">By payment method</h3>
                  {(() => {
                    const methodsMap =
                      selected.summary.byMethod ??
                      selected.summary.by_method ??
                      (selected.summary.payments ?? []).reduce<Record<string, number>>((acc, p) => {
                        acc[p.method] = (acc[p.method] ?? 0) + Number(p.amount);
                        return acc;
                      }, {});
                    const entries = Object.entries(methodsMap);
                    if (entries.length === 0) {
                      return <p className="text-[14px] text-[#0E0E0E]/70">No payments recorded in this week.</p>;
                    }
                    return (
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[14px]">
                        {entries.map(([m, amt]) => (
                          <div key={m} className="rounded-xl border border-black/10 px-3 py-2">
                            <span className="capitalize text-[#0E0E0E]/70">{m}</span>
                            <div className="font-num font-semibold text-[#0E0E0E]">
                              PKR {Number(amt).toLocaleString('en-US')}
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                <div>
                  <h3 className="text-[15px] font-semibold text-[#0E0E0E] mb-2">Overdue members</h3>
                  {(selected.summary.overdueList ?? []).length === 0 ? (
                    <p className="text-[14px] text-[#0E0E0E]/70">No overdue members.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[14px] border-collapse min-w-[420px]">
                        <thead>
                          <tr className="border-b border-black/10 text-[#0E0E0E]/70">
                            <th className="py-2">Member</th>
                            <th className="py-2">Code</th>
                            <th className="py-2">Days late</th>
                            <th className="py-2 text-right">Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/10">
                          {selected.summary.overdueList!.map((o) => (
                            <tr key={o.memberCode}>
                              <td className="py-2 font-medium text-[#0E0E0E]">{o.memberName}</td>
                              <td className="py-2 font-num text-[#0E0E0E]/75">{o.memberCode}</td>
                              <td className="py-2 font-num text-[#B3240B]">{o.daysLate}d</td>
                              <td className="py-2 font-num text-right font-semibold text-[#0E0E0E]">
                                PKR {Number(o.balance).toLocaleString('en-US')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl bg-black/[0.04] p-4 text-[14px] text-[#0E0E0E]/80 flex flex-wrap gap-x-6 gap-y-2">
                  <span>Emails sent: <strong>{selected.summary.messagesSummary?.emailsSent ?? 0}</strong></span>
                  <span>Emails failed: <strong>{selected.summary.messagesSummary?.emailsFailed ?? 0}</strong></span>
                  <span>WhatsApp sent: <strong>{selected.summary.messagesSummary?.whatsappSent ?? 0}</strong></span>
                  <span>
                    Unclosed days:{' '}
                    <strong>
                      {(selected.summary.dailyCloses ?? []).filter((c) => !c.closed).length}
                    </strong>
                  </span>
                </div>
              </Card>
            ) : null}
          </div>
        )
      ) : null}

      {/* Tab 2: Monthly */}
      {tab === 'monthly' ? (
        <Card variant="dark" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[20px] font-bold">Last 12 months</h2>
            <Button variant="secondary" size="sm" onClick={downloadMonthlyCsv} icon={<DownloadSimple size={16} />}>
              Download monthly CSV
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[14px] border-collapse">
              <thead className="border-b border-white/[0.08] text-[#A8A8A2]">
                <tr>
                  <th className="py-3 pr-4">Month</th>
                  <th className="py-3 px-3 text-right">Members paid</th>
                  <th className="py-3 px-3 text-right">Avg days late</th>
                  <th className="py-3 px-3 text-right">Overdue at end</th>
                  <th className="py-3 px-3 text-right">Messages sent</th>
                  <th className="py-3 pl-3 text-right">Collected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {(monthlyData?.months ?? []).map((m) => (
                  <tr key={m.month}>
                    <td className="py-3 pr-4 font-medium text-[#F4F4F0]">{m.label}</td>
                    <td className="py-3 px-3 font-num text-right text-[#A8A8A2]">{m.membersPaid}</td>
                    <td className="py-3 px-3 font-num text-right text-[#A8A8A2]">{m.avgDaysLate}d</td>
                    <td className="py-3 px-3 font-num text-right text-[#A8A8A2]">{m.overdueAtMonthEnd}</td>
                    <td className="py-3 px-3 font-num text-right text-[#A8A8A2]">{m.messagesSent}</td>
                    <td className="py-3 pl-3 font-num text-right font-semibold text-[#E6FF3F]">{formatRs(m.collected)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {/* Tab 3: Exports */}
      {tab === 'exports' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[
            {
              title: 'All members',
              desc: 'Every member, phone, email, fee standing, days late, and balance.',
              href: '/api/exports/members.csv',
            },
            {
              title: 'All payments',
              desc: 'Every payment with date, method, staff name, and void notes.',
              href: '/api/exports/payments.csv',
            },
            {
              title: 'All messages',
              desc: 'Every email and WhatsApp message planned, sent, or failed.',
              href: '/api/exports/messages.csv',
            },
          ].map((ex) => (
            <Card key={ex.title} variant="dark" className="flex flex-col justify-between gap-5">
              <div>
                <h2 className="font-display text-[20px] font-bold">{ex.title}</h2>
                <p className="mt-2 text-[14px] text-[#A8A8A2]">{ex.desc}</p>
              </div>
              <a href={ex.href} download>
                <Button variant="primary" size="md" icon={<DownloadSimple size={18} />}>
                  Download CSV
                </Button>
              </a>
            </Card>
          ))}
        </div>
      ) : null}
    </div>
  );
};
