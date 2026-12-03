import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle, Warning } from '@phosphor-icons/react';
import { apiFetch } from '../lib/api';
import { addDaysClient, formatHuman, formatPKDateTime, formatRs, formatShortDate } from '../lib/format';
import { usePortal } from '../components/PortalContext';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Controls';
import { DatePicker } from '../components/ui/DatePicker';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState, ErrorState, ProgressRing, Skeleton } from '../components/ui/Feedback';
import { StatusPill, type DerivedStatus } from '../components/ui/StatusPill';
import { useToast } from '../components/ui/Toast';

interface CloseRow {
  member_id: string;
  member_code: string;
  full_name: string;
  has_photo: boolean;
  phone: string | null;
  derivedStatus: DerivedStatus;
  daysLate: number;
  balance: number;
  messagesSent: number;
  paidOnDateAmount: number;
  decision: 'paid' | 'unpaid' | 'promised' | null;
  promise_date: string | null;
  note: string | null;
}

interface CloseResponse {
  date: string;
  close: {
    id: string;
    close_date: string;
    closed_by: string;
    closed_at: string;
    collected_amount: number;
    paid_count: number;
    unpaid_count: number;
    promised_count: number;
    note: string | null;
  } | null;
  rows: CloseRow[];
  collectedOnDate: number;
  postClosePaymentsCount: number;
  unclosedDays: string[];
}

export const DailyClosePage: React.FC = () => {
  const { todayStr, openMarkPaid } = usePortal();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialDate = searchParams.get('date') || todayStr;
  const [dateStr, setDateStr] = useState(initialDate);

  const [localRows, setLocalRows] = useState<CloseRow[]>([]);
  const [promiseTarget, setPromiseTarget] = useState<CloseRow | null>(null);
  const [promiseDate, setPromiseDate] = useState(() => addDaysClient(todayStr, 2));
  const [promiseNote, setPromiseNote] = useState('');

  const [commitOpen, setCommitOpen] = useState(false);
  const [closeNote, setCloseNote] = useState('');
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  const qc = useQueryClient();
  const { showToast } = useToast();

  useEffect(() => {
    const pDate = searchParams.get('date');
    if (pDate) setDateStr(pDate);
  }, [searchParams]);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['close', dateStr],
    queryFn: () => apiFetch<CloseResponse>(`/api/close/${dateStr}`),
  });

  useEffect(() => {
    if (data?.rows) setLocalRows(data.rows);
  }, [data?.rows]);

  const changeDate = (next: string) => {
    setDateStr(next);
    const p = new URLSearchParams(searchParams);
    p.set('date', next);
    setSearchParams(p, { replace: true });
  };

  const decisionMutation = useMutation({
    mutationFn: (payload: {
      member_id: string;
      decision: 'paid' | 'unpaid' | 'promised';
      promise_date?: string | null;
      note?: string | null;
    }) =>
      apiFetch(`/api/close/${dateStr}/decision`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['close', dateStr] });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const commitMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/close/${dateStr}/commit`, {
        method: 'POST',
        body: JSON.stringify({
          note: closeNote.trim() || null,
          items: localRows.map((r) => ({
            member_id: r.member_id,
            decision: r.decision!,
            balance_snapshot: r.balance,
            days_late_snapshot: r.daysLate,
            promise_date: r.promise_date,
            note: r.note,
          })),
        }),
      }),
    onSuccess: async () => {
      setCommitOpen(false);
      setCloseNote('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['close'] }),
        qc.invalidateQueries({ queryKey: ['today'] }),
        qc.invalidateQueries({ queryKey: ['members'] }),
      ]);
      showToast({ message: `${formatShortDate(dateStr)} closed.`, tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const reopenMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/close/${dateStr}/reopen`, {
        method: 'POST',
        body: JSON.stringify({ reason: reopenReason }),
      }),
    onSuccess: async () => {
      setReopenOpen(false);
      setReopenReason('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['close'] }),
        qc.invalidateQueries({ queryKey: ['today'] }),
      ]);
      showToast({ message: 'Daily close reopened.' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const handleSetDecision = (row: CloseRow, decision: 'unpaid' | 'promised', pDate?: string, noteText?: string) => {
    setLocalRows((prev) =>
      prev.map((r) =>
        r.member_id === row.member_id
          ? { ...r, decision, promise_date: decision === 'promised' ? pDate ?? null : null, note: noteText ?? r.note }
          : r
      )
    );
    decisionMutation.mutate({
      member_id: row.member_id,
      decision,
      promise_date: decision === 'promised' ? pDate ?? null : null,
      note: noteText ?? row.note,
    });
  };

  if (isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-16 w-64" />
        <Skeleton className="h-32 w-full rounded-[28px]" />
        <Skeleton className="h-80 w-full rounded-[28px]" />
      </div>
    );
  }

  if (error || !data) {
    return <ErrorState message={(error as Error)?.message ?? 'Could not load Daily Close.'} onRetry={() => refetch()} />;
  }

  const decidedCount = localRows.filter((r) => r.decision !== null).length;
  const allDecided = localRows.length === 0 || decidedCount === localRows.length;
  const isClosed = Boolean(data.close);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] sm:text-[36px] font-bold">Daily Close</h1>
          <p className="mt-1 text-[14px] text-[#A8A8A2]">
            Confirm every due or overdue member before ending the day
          </p>
        </div>

        <div className="w-full sm:w-48">
          <DatePicker id="close-date" label="Close date" value={dateStr} onChange={changeDate} />
        </div>
      </div>

      {/* Missed unclosed days strip */}
      {data.unclosedDays.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[20px] bg-[#1A120A] border border-[#FF5A1F]/35 px-4 py-3">
          <span className="text-[14px] text-[#FF8A1F] font-medium">Not closed:</span>
          {data.unclosedDays.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => changeDate(d)}
              className={`rounded-full px-3 py-1 text-[13px] font-medium border transition-colors ${
                d === dateStr
                  ? 'bg-[#FF5A1F] text-[#0E0E0E] border-[#FF5A1F]'
                  : 'bg-[#121212] text-[#F4F4F0] border-white/10 hover:border-white/30'
              }`}
            >
              {formatShortDate(d)}
            </button>
          ))}
        </div>
      ) : null}

      {/* Post-close payment warning */}
      {isClosed && data.postClosePaymentsCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-[#1A120A] border border-[#FF5A1F]/40 px-5 py-3.5">
          <div className="flex items-center gap-2.5 text-[14px] text-[#F4F4F0]">
            <Warning weight="light" size={20} className="text-[#FF5A1F]" />
            <span>{data.postClosePaymentsCount} payment(s) recorded after this day was closed.</span>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setReopenOpen(true)}>
            Reopen to update
          </Button>
        </div>
      ) : null}

      {/* Summary bar */}
      <Card variant={isClosed ? 'raised' : 'dark'} className="flex flex-wrap items-center justify-between gap-5">
        <div className="flex items-center gap-5">
          <ProgressRing value={decidedCount} max={Math.max(1, localRows.length)} size={74} strokeWidth={6} />
          <div>
            <p className="font-num text-[22px] font-semibold text-[#F4F4F0]">
              {isClosed ? 'Day closed' : `${decidedCount} of ${localRows.length} decided`}
            </p>
            <p className="text-[14px] text-[#A8A8A2]">
              Collected on {formatShortDate(dateStr)}:{' '}
              <span className="font-num text-[#E6FF3F] font-medium">{formatRs(data.collectedOnDate)}</span>
            </p>
            {data.close ? (
              <p className="mt-1 text-[13px] text-[#A8A8A2]">
                Closed by {data.close.closed_by} on {formatPKDateTime(data.close.closed_at)}
                {data.close.note ? ` · "${data.close.note}"` : ''}
              </p>
            ) : null}
          </div>
        </div>

        {isClosed ? (
          <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
            <span className="inline-flex items-center gap-2 rounded-full bg-[#E6FF3F]/15 px-4 py-2 text-[14px] font-medium text-[#E6FF3F]">
              <CheckCircle weight="fill" size={18} />
              Closed
            </span>
            <Button variant="secondary" size="md" onClick={() => setReopenOpen(true)}>
              Reopen
            </Button>
          </div>
        ) : (
          <Button
            variant="primary"
            size="lg"
            magnetic
            className="w-full sm:w-auto"
            disabled={!allDecided}
            onClick={() => setCommitOpen(true)}
          >
            Close the day
          </Button>
        )}
      </Card>

      {/* Member decision rows */}
      {localRows.length === 0 ? (
        <Card variant="dark">
          <EmptyState title="No due or overdue members on this date." />
        </Card>
      ) : (
        <div className="space-y-3">
          {localRows.map((row) => (
            <Card key={row.member_id} variant="dark" className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <Avatar
                    memberId={row.member_id}
                    memberCode={row.member_code}
                    name={row.full_name}
                    hasPhoto={row.has_photo}
                    size={46}
                  />
                  <div className="min-w-0">
                    <Link
                      to={`/members/${row.member_id}`}
                      className="text-[16px] font-medium text-[#F4F4F0] hover:text-[#E6FF3F]"
                    >
                      {row.full_name}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-2.5 text-[13px] text-[#A8A8A2]">
                      <StatusPill status={row.derivedStatus} daysLate={row.daysLate} />
                      {row.balance > 0 ? (
                        <span className="font-num text-[#F4F4F0]">Owes {formatRs(row.balance)}</span>
                      ) : (
                        <span className="font-num text-[#E6FF3F]">Paid {formatRs(row.paidOnDateAmount)}</span>
                      )}
                      <span>· {row.messagesSent} reminders sent</span>
                    </div>
                    {row.decision === 'promised' && row.promise_date ? (
                      <p className="mt-1 text-[13px] text-[#E6FF3F]">
                        Will pay on {formatHuman(row.promise_date)}
                        {row.note ? ` — ${row.note}` : ''}
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* 3 segmented decision buttons */}
                <div className="grid grid-cols-3 gap-2 w-full sm:w-auto sm:flex sm:items-center">
                  <button
                    type="button"
                    disabled={isClosed}
                    onClick={() => openMarkPaid(row.member_id)}
                    className={`min-h-[44px] rounded-full px-3 sm:px-4 text-[13px] sm:text-[14px] font-medium border whitespace-nowrap transition-colors ${
                      row.decision === 'paid'
                        ? 'bg-[#E6FF3F] text-[#0E0E0E] border-[#E6FF3F]'
                        : 'bg-[#1A1A1A] text-[#F4F4F0] border-white/10 hover:border-white/25'
                    }`}
                  >
                    Paid
                  </button>
                  <button
                    type="button"
                    disabled={isClosed}
                    onClick={() => handleSetDecision(row, 'unpaid')}
                    className={`min-h-[44px] rounded-full px-3 sm:px-4 text-[13px] sm:text-[14px] font-medium border whitespace-nowrap transition-colors ${
                      row.decision === 'unpaid'
                        ? 'bg-[#FF5A1F] text-[#0E0E0E] border-[#FF5A1F]'
                        : 'bg-[#1A1A1A] text-[#F4F4F0] border-white/10 hover:border-white/25'
                    }`}
                  >
                    Unpaid
                  </button>
                  <button
                    type="button"
                    disabled={isClosed}
                    onClick={() => {
                      setPromiseTarget(row);
                      setPromiseDate(row.promise_date ?? addDaysClient(dateStr, 2));
                      setPromiseNote(row.note ?? '');
                    }}
                    className={`min-h-[44px] rounded-full px-3 sm:px-4 text-[13px] sm:text-[14px] font-medium border whitespace-nowrap transition-colors ${
                      row.decision === 'promised'
                        ? 'bg-[#F3F2EC] text-[#0E0E0E] border-[#F3F2EC]'
                        : 'bg-[#1A1A1A] text-[#F4F4F0] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <span className="sm:hidden">Will pay</span>
                    <span className="hidden sm:inline">Will pay on...</span>
                  </button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Promise modal */}
      <Dialog open={Boolean(promiseTarget)} onClose={() => setPromiseTarget(null)} title="Will pay on...">
        <div className="space-y-4">
          <DatePicker
            id="close-promise-date"
            label="Promised date"
            value={promiseDate}
            min={addDaysClient(dateStr, 1)}
            max={addDaysClient(dateStr, 30)}
            onChange={setPromiseDate}
          />
          <Input
            id="close-promise-note"
            label="Note (optional)"
            value={promiseNote}
            onChange={(e) => setPromiseNote(e.target.value)}
            placeholder="e.g. Coming tomorrow evening"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setPromiseTarget(null)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                if (promiseTarget) {
                  handleSetDecision(promiseTarget, 'promised', promiseDate, promiseNote);
                  setPromiseTarget(null);
                }
              }}
            >
              Save
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Confirm commit modal */}
      <Dialog open={commitOpen} onClose={() => setCommitOpen(false)} title={`Close ${formatShortDate(dateStr)}`}>
        <div className="space-y-4">
          <p className="text-[14px] text-[#A8A8A2]">
            Paid: {localRows.filter((r) => r.decision === 'paid').length} · Unpaid:{' '}
            {localRows.filter((r) => r.decision === 'unpaid').length} · Promised:{' '}
            {localRows.filter((r) => r.decision === 'promised').length}. Collected:{' '}
            <strong className="text-[#E6FF3F]">{formatRs(data.collectedOnDate)}</strong>.
          </p>
          <Input
            id="close-note"
            label="Day note (optional)"
            value={closeNote}
            onChange={(e) => setCloseNote(e.target.value)}
            placeholder="Anything notable today"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setCommitOpen(false)}>Cancel</Button>
            <Button variant="primary" loading={commitMutation.isPending} onClick={() => commitMutation.mutate()}>
              Confirm close
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Reopen modal */}
      <Dialog open={reopenOpen} onClose={() => setReopenOpen(false)} title="Reopen Daily Close">
        <div className="space-y-4">
          <Input
            id="reopen-reason"
            label="Reason (at least 5 characters)"
            value={reopenReason}
            onChange={(e) => setReopenReason(e.target.value)}
            placeholder="e.g. Recorded late evening cash payment"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setReopenOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={reopenReason.trim().length < 5}
              loading={reopenMutation.isPending}
              onClick={() => reopenMutation.mutate()}
            >
              Reopen
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
};
