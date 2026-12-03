import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DownloadSimple, MagnifyingGlass } from '@phosphor-icons/react';
import { apiFetch } from '../lib/api';
import { formatHuman, formatRs } from '../lib/format';
import { CountUp } from '../motion/CountUp';
import { usePortal } from '../components/PortalContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input, Switch } from '../components/ui/Controls';
import { DatePicker } from '../components/ui/DatePicker';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/Feedback';
import { useToast } from '../components/ui/Toast';

interface PaymentItem {
  id: string;
  member_id: string;
  member_name: string;
  member_code: string;
  amount: number;
  method: string;
  paid_on: string;
  note: string | null;
  recorded_by: string;
  recorded_at: string;
  voided: number;
  void_reason: string | null;
}

interface PaymentsResponse {
  payments: PaymentItem[];
  totals: {
    today: number;
    week: number;
    month: number;
    byMethod: Record<string, number>;
  };
}

export const PaymentsPage: React.FC = () => {
  const { openMarkPaid } = usePortal();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [method, setMethod] = useState('all');
  const [recordedBy, setRecordedBy] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [includeVoided, setIncludeVoided] = useState(false);

  const [voidId, setVoidId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const queryStr = useMemo(() => {
    const p = new URLSearchParams();
    if (method !== 'all') p.set('method', method);
    if (recordedBy !== 'all') p.set('recorded_by', recordedBy);
    if (fromDate) p.set('from', fromDate);
    if (toDate) p.set('to', toDate);
    if (search.trim()) p.set('search', search.trim());
    if (includeVoided) p.set('include_voided', 'true');
    return p.toString();
  }, [method, recordedBy, fromDate, toDate, search, includeVoided]);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['payments', queryStr],
    queryFn: () => apiFetch<PaymentsResponse>(`/api/payments?${queryStr}`),
  });

  const voidMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/payments/${voidId}/void`, {
        method: 'POST',
        body: JSON.stringify({ reason: voidReason }),
      }),
    onSuccess: async () => {
      setVoidId(null);
      setVoidReason('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['payments'] }),
        qc.invalidateQueries({ queryKey: ['members'] }),
        qc.invalidateQueries({ queryKey: ['today'] }),
        qc.invalidateQueries({ queryKey: ['close'] }),
      ]);
      showToast({ message: 'Payment voided and cycle updated.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  if (isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-14 w-64" />
        <Skeleton className="h-32 w-full rounded-[28px]" />
        <Skeleton className="h-80 w-full rounded-[28px]" />
      </div>
    );
  }

  if (error || !data) {
    return <ErrorState message={(error as Error)?.message ?? 'Could not load payments.'} onRetry={() => refetch()} />;
  }

  const methodSegments = [
    { key: 'cash', label: 'Cash', color: '#E6FF3F' },
    { key: 'easypaisa', label: 'Easypaisa', color: '#FF8A1F' },
    { key: 'jazzcash', label: 'JazzCash', color: '#FF5A1F' },
    { key: 'bank', label: 'Bank', color: '#F3F2EC' },
    { key: 'other', label: 'Other', color: '#6F6F6A' },
  ];
  const monthSum = Math.max(1, data.totals.month);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] sm:text-[36px] font-bold">Payments</h1>
          <p className="mt-1 text-[14px] text-[#A8A8A2]">Every fee recorded across cash, wallet, and bank</p>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <a href="/api/exports/payments.csv" download className="flex-1 sm:flex-none">
            <Button variant="secondary" size="md" className="w-full sm:w-auto" icon={<DownloadSimple weight="light" size={18} />}>
              Export CSV
            </Button>
          </a>
          <Button variant="primary" size="md" magnetic className="flex-1 sm:flex-none" onClick={() => openMarkPaid()}>
            Mark paid
          </Button>
        </div>
      </div>

      {/* Summary cards + method split */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
        <Card variant="fire">
          <p className="text-[14px] text-[#F4F4F0]/80">Today</p>
          <div className="mt-2 hero-num text-[32px] sm:text-[38px]">
            <CountUp value={data.totals.today} prefix="Rs" />
          </div>
        </Card>
        <Card variant="dark">
          <p className="text-[14px] text-[#A8A8A2]">This week</p>
          <div className="mt-2 hero-num text-[32px] sm:text-[38px]">
            <CountUp value={data.totals.week} prefix="Rs" />
          </div>
        </Card>
        <Card variant="dark">
          <p className="text-[14px] text-[#A8A8A2]">This month</p>
          <div className="mt-2 hero-num text-[32px] sm:text-[38px] text-[#E6FF3F]">
            <CountUp value={data.totals.month} prefix="Rs" />
          </div>
        </Card>
      </div>

      {/* Method bar */}
      <Card variant="dark" className="py-5">
        <div className="h-3 w-full rounded-full bg-white/[0.06] overflow-hidden flex">
          {methodSegments.map((seg) => {
            const val = data.totals.byMethod[seg.key] ?? 0;
            const pct = (val / monthSum) * 100;
            if (pct <= 0) return null;
            return <div key={seg.key} style={{ width: `${pct}%`, backgroundColor: seg.color }} />;
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
          {methodSegments.map((seg) => (
            <div key={seg.key} className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: seg.color }} />
              <span className="text-[#A8A8A2]">{seg.label}:</span>
              <span className="font-num text-[#F4F4F0]">{formatRs(data.totals.byMethod[seg.key] ?? 0)}</span>
            </div>
          ))}
        </div>
      </Card>

      {/* Filters */}
      <Card variant="dark" className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div className="lg:col-span-2 relative">
            <MagnifyingGlass
              weight="light"
              size={18}
              className="absolute left-4 top-1/2 -translate-y-1/2 text-[#A8A8A2]"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search member or code..."
              className="w-full min-h-[46px] rounded-full bg-[#1A1A1A] border border-white/10 pl-11 pr-4 text-[15px] text-[#F4F4F0] placeholder:text-[#6F6F6A]"
            />
          </div>

          <select
            aria-label="Filter by method"
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            className="min-h-[46px] rounded-[12px] bg-[#1A1A1A] border border-white/10 px-3.5 text-[14px] text-[#F4F4F0]"
          >
            <option value="all">All methods</option>
            <option value="cash">Cash</option>
            <option value="easypaisa">Easypaisa</option>
            <option value="jazzcash">JazzCash</option>
            <option value="bank">Bank</option>
            <option value="other">Other</option>
          </select>

          <select
            aria-label="Filter by staff"
            value={recordedBy}
            onChange={(e) => setRecordedBy(e.target.value)}
            className="min-h-[46px] rounded-[12px] bg-[#1A1A1A] border border-white/10 px-3.5 text-[14px] text-[#F4F4F0]"
          >
            <option value="all">Recorded by anyone</option>
            <option value="Mohsin Zulfiqar">Mohsin Zulfiqar</option>
            <option value="Haroon">Haroon</option>
          </select>

          <Switch
            id="inc-voided"
            label="Show voided"
            checked={includeVoided}
            onChange={setIncludeVoided}
          />
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-end gap-3">
          <div className="sm:w-44">
            <DatePicker id="pay-from" label="From date" value={fromDate} onChange={setFromDate} />
          </div>
          <div className="sm:w-44">
            <DatePicker id="pay-to" label="To date" value={toDate} onChange={setToDate} />
          </div>
          {(fromDate || toDate || method !== 'all' || recordedBy !== 'all' || search) ? (
            <Button
              variant="ghost"
              size="sm"
              className="col-span-2 sm:col-span-1 justify-self-start"
              onClick={() => {
                setFromDate('');
                setToDate('');
                setMethod('all');
                setRecordedBy('all');
                setSearch('');
              }}
            >
              Reset filters
            </Button>
          ) : null}
        </div>
      </Card>

      {/* Payments table / mobile list */}
      {data.payments.length === 0 ? (
        <Card variant="dark">
          <EmptyState title="No payments found for this filter." />
        </Card>
      ) : (
        <>
          <Card variant="dark" className="hidden md:block p-0 overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#161615] border-b border-white/[0.08] text-[13px] text-[#A8A8A2]">
                <tr>
                  <th className="py-3.5 pl-6 pr-3 font-medium">Date</th>
                  <th className="py-3.5 px-3 font-medium">Member</th>
                  <th className="py-3.5 px-3 font-medium">Method</th>
                  <th className="py-3.5 px-3 font-medium">Recorded by</th>
                  <th className="py-3.5 px-3 font-medium">Note</th>
                  <th className="py-3.5 px-3 font-medium text-right">Amount</th>
                  <th className="py-3.5 pl-3 pr-6 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {data.payments.map((p) => (
                  <tr key={p.id} className={p.voided ? 'opacity-50' : 'hover:bg-white/[0.02]'}>
                    <td className="py-3.5 pl-6 pr-3 font-num text-[14px] text-[#F4F4F0]">
                      {formatHuman(p.paid_on)}
                    </td>
                    <td className="py-3.5 px-3">
                      <Link to={`/members/${p.member_id}`} className="text-[15px] font-medium text-[#F4F4F0] hover:text-[#E6FF3F]">
                        {p.member_name}
                      </Link>
                      <span className="ml-2 text-[13px] text-[#6F6F6A]">{p.member_code}</span>
                    </td>
                    <td className="py-3.5 px-3 text-[14px] text-[#A8A8A2] capitalize">{p.method}</td>
                    <td className="py-3.5 px-3 text-[14px] text-[#A8A8A2]">{p.recorded_by}</td>
                    <td className="py-3.5 px-3 text-[13px] text-[#6F6F6A] max-w-[220px] truncate">
                      {p.voided ? `Voided: ${p.void_reason}` : p.note || '—'}
                    </td>
                    <td className={`py-3.5 px-3 font-num text-[15px] font-semibold text-right ${p.voided ? 'line-through text-[#6F6F6A]' : 'text-[#F4F4F0]'}`}>
                      {formatRs(p.amount)}
                    </td>
                    <td className="py-3.5 pl-3 pr-6 text-right">
                      {!p.voided ? (
                        <Button variant="ghost" size="sm" onClick={() => setVoidId(p.id)}>
                          Void
                        </Button>
                      ) : (
                        <span className="text-[13px] text-[#FF5A1F]">Voided</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <div className="md:hidden space-y-3">
            {data.payments.map((p) => (
              <Card key={p.id} variant="dark" className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Link to={`/members/${p.member_id}`} className="text-[16px] font-medium text-[#F4F4F0]">
                      {p.member_name}
                    </Link>
                    <p className="text-[13px] text-[#A8A8A2] mt-0.5 capitalize">
                      {formatHuman(p.paid_on)} · {p.method} · by {p.recorded_by}
                    </p>
                  </div>
                  <span className={`font-num text-[16px] font-semibold ${p.voided ? 'line-through text-[#6F6F6A]' : 'text-[#E6FF3F]'}`}>
                    {formatRs(p.amount)}
                  </span>
                </div>
                {p.note && !p.voided ? <p className="mt-2 text-[13px] text-[#6F6F6A]">{p.note}</p> : null}
                {p.voided ? (
                  <p className="mt-2 text-[13px] text-[#FF5A1F]">Voided: {p.void_reason}</p>
                ) : (
                  <div className="mt-3 flex justify-end">
                    <Button variant="ghost" size="sm" onClick={() => setVoidId(p.id)}>
                      Void
                    </Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        </>
      )}

      <Dialog open={Boolean(voidId)} onClose={() => setVoidId(null)} title="Void payment">
        <div className="space-y-4">
          <p className="text-[14px] text-[#A8A8A2]">
            Voiding keeps this record visible in history but removes its allocation from the member's fee cycle.
          </p>
          <Input
            id="payments-void-reason"
            label="Reason (at least 5 characters)"
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder="e.g. Duplicate entry"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setVoidId(null)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={voidReason.trim().length < 5}
              loading={voidMutation.isPending}
              onClick={() => voidMutation.mutate()}
            >
              Void payment
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
};
