import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle, Fingerprint } from '@phosphor-icons/react';
import { apiFetch } from '../../lib/api';
import { formatHuman, formatTimePK } from '../../lib/format';
import { usePortal } from '../../components/PortalContext';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { DatePicker } from '../../components/ui/DatePicker';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback';
import { useToast } from '../../components/ui/Toast';
import { NotFoundPage } from '../../pages/NotFoundPage';

interface AttendanceRow {
  id: string;
  member_id: string | null;
  member_name: string | null;
  member_code: string | null;
  device_user_id: string;
  punched_at: string;
  source: string;
  allowed: number;
}

export const AttendancePage: React.FC = () => {
  const { featureAttendance, todayStr } = usePortal();
  const [dateStr, setDateStr] = useState(todayStr);
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const qc = useQueryClient();
  const { showToast } = useToast();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['attendance', dateStr],
    queryFn: () =>
      apiFetch<{
        date: string;
        todayCheckins: number;
        unpaidCheckedInCount: number;
        unmatchedCount: number;
        logs: AttendanceRow[];
      }>(`/api/attendance?date=${dateStr}`),
    enabled: featureAttendance,
  });

  const { data: membersData } = useQuery({
    queryKey: ['members'],
    queryFn: () => apiFetch<{ members: Array<{ id: string; full_name: string; member_code: string }> }>('/api/members'),
    enabled: featureAttendance,
  });

  const checkinMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/attendance/checkin', {
        method: 'POST',
        body: JSON.stringify({ member_id: selectedMemberId }),
      }),
    onSuccess: async () => {
      setSelectedMemberId('');
      await qc.invalidateQueries({ queryKey: ['attendance'] });
      showToast({ message: 'Check-in recorded.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  if (!featureAttendance) return <NotFoundPage />;

  if (isLoading) return <Skeleton className="h-72 rounded-[28px]" />;
  if (error || !data) {
    return <ErrorState message={(error as Error)?.message ?? 'Could not load attendance.'} onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] sm:text-[36px] font-bold">Attendance</h1>
          <p className="mt-1 text-[14px] text-[#A8A8A2]">Biometric punches and manual front-desk check-ins</p>
        </div>
        <div className="w-48">
          <DatePicker id="att-date" label="Date" value={dateStr} onChange={setDateStr} />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card variant="dark">
          <p className="text-[13px] text-[#A8A8A2]">Check-ins on {formatHuman(dateStr)}</p>
          <p className="mt-1 font-num text-[32px] font-semibold text-[#E6FF3F]">{data.todayCheckins}</p>
        </Card>
        <Card variant="dark">
          <p className="text-[13px] text-[#A8A8A2]">Unpaid check-ins</p>
          <p className="mt-1 font-num text-[32px] font-semibold text-[#FF5A1F]">{data.unpaidCheckedInCount}</p>
        </Card>
        <Card variant="dark">
          <p className="text-[13px] text-[#A8A8A2]">Unmatched device IDs</p>
          <p className="mt-1 font-num text-[32px] font-semibold text-[#F4F4F0]">{data.unmatchedCount}</p>
        </Card>
      </div>

      <Card variant="dark" className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Select member to check in"
          value={selectedMemberId}
          onChange={(e) => setSelectedMemberId(e.target.value)}
          className="flex-1 min-w-[220px] min-h-[46px] rounded-[12px] bg-[#1A1A1A] border border-white/10 px-4 text-[15px] text-[#F4F4F0]"
        >
          <option value="">Select member for manual check-in...</option>
          {(membersData?.members ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.full_name} ({m.member_code})
            </option>
          ))}
        </select>
        <Button
          variant="primary"
          disabled={!selectedMemberId}
          loading={checkinMutation.isPending}
          onClick={() => checkinMutation.mutate()}
          icon={<Fingerprint weight="light" size={18} />}
        >
          Record check-in
        </Button>
      </Card>

      <Card variant="dark">
        {data.logs.length === 0 ? (
          <EmptyState title="No check-ins recorded on this date." />
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {data.logs.map((row) => (
              <div key={row.id} className="py-3.5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <Avatar name={row.member_name ?? row.device_user_id} size={38} />
                  <div>
                    {row.member_id ? (
                      <Link to={`/members/${row.member_id}`} className="text-[15px] font-medium text-[#F4F4F0] hover:text-[#E6FF3F]">
                        {row.member_name} ({row.member_code})
                      </Link>
                    ) : (
                      <span className="text-[15px] text-[#FF8A1F]">Unmatched ID: {row.device_user_id}</span>
                    )}
                    <p className="text-[13px] text-[#A8A8A2] capitalize">
                      Source: {row.source} · {row.allowed ? 'Allowed' : 'Overdue'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 font-num text-[14px] text-[#A8A8A2]">
                  {row.allowed ? <CheckCircle size={18} className="text-[#E6FF3F]" /> : null}
                  <span>{formatTimePK(row.punched_at)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
