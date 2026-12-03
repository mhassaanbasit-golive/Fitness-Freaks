import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../lib/api';
import { formatHuman, formatTimePK } from '../../lib/format';
import { Card } from '../../components/ui/Card';
import { EmptyState, Skeleton } from '../../components/ui/Feedback';

export const MemberAttendanceTab: React.FC<{ memberId: string }> = ({ memberId }) => {
  const { data, isLoading } = useQuery({
    queryKey: ['attendance', 'member', memberId],
    queryFn: () =>
      apiFetch<{
        monthVisits: number;
        totalVisits: number;
        logs: Array<{ id: string; punched_at: string; source: string; allowed: number }>;
      }>(`/api/attendance/member/${memberId}`),
  });

  if (isLoading) return <Skeleton className="h-48 rounded-[28px]" />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <Card variant="dark">
          <p className="text-[13px] text-[#A8A8A2]">Visits this month</p>
          <p className="mt-1 font-num text-[28px] font-semibold text-[#E6FF3F]">{data?.monthVisits ?? 0}</p>
        </Card>
        <Card variant="dark">
          <p className="text-[13px] text-[#A8A8A2]">Total recorded visits</p>
          <p className="mt-1 font-num text-[28px] font-semibold text-[#F4F4F0]">{data?.totalVisits ?? 0}</p>
        </Card>
      </div>

      <Card variant="dark">
        {(data?.logs ?? []).length === 0 ? (
          <EmptyState title="No check-ins recorded for this member yet." />
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {data!.logs.map((l) => (
              <div key={l.id} className="py-3 flex items-center justify-between text-[14px]">
                <span className="text-[#F4F4F0]">{formatHuman(l.punched_at.slice(0, 10))}</span>
                <span className="text-[#A8A8A2] capitalize">{l.source}</span>
                <span className="font-num text-[#A8A8A2]">{formatTimePK(l.punched_at)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
