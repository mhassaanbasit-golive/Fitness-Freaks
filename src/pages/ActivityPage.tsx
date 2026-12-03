import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DownloadSimple, MagnifyingGlass } from '@phosphor-icons/react';
import { apiFetch } from '../lib/api';
import { formatHuman, formatTimePK } from '../lib/format';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { DatePicker } from '../components/ui/DatePicker';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/Feedback';

interface ActivityItem {
  id: string;
  user_id: string | null;
  user_name: string | null;
  action: string;
  summary: string;
  created_at: string;
}

function pkDateKey(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export const ActivityPage: React.FC = () => {
  const [person, setPerson] = useState('all');
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const queryStr = useMemo(() => {
    const p = new URLSearchParams();
    if (person !== 'all') p.set('person', person);
    if (category !== 'all') p.set('category', category);
    if (search.trim()) p.set('search', search.trim());
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    return p.toString();
  }, [person, category, search, from, to]);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['activity', queryStr],
    queryFn: () => apiFetch<{ items: ActivityItem[] }>(`/api/activity?${queryStr}`),
  });

  const grouped = useMemo(() => {
    const groups = new Map<string, ActivityItem[]>();
    for (const item of data?.items ?? []) {
      const k = pkDateKey(item.created_at);
      const arr = groups.get(k) ?? [];
      arr.push(item);
      groups.set(k, arr);
    }
    return Array.from(groups.entries());
  }, [data?.items]);

  const exportCsv = () => {
    const rows = data?.items ?? [];
    const lines = [
      ['Timestamp', 'Staff', 'Action', 'Summary'].join(','),
      ...rows.map((r) =>
        [
          r.created_at,
          `"${(r.user_name ?? 'System').replace(/"/g, '""')}"`,
          r.action,
          `"${r.summary.replace(/"/g, '""')}"`,
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fitness-freaks-activity.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-14 w-64" />
        <Skeleton className="h-80 w-full rounded-[28px]" />
      </div>
    );
  }

  if (error || !data) {
    return <ErrorState message={(error as Error)?.message ?? 'Could not load activity.'} onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] sm:text-[36px] font-bold">Activity log</h1>
          <p className="mt-1 text-[14px] text-[#A8A8A2]">
            Every change, payment, message, and sign-in with staff name and time
          </p>
        </div>
        <Button variant="secondary" size="md" onClick={exportCsv} icon={<DownloadSimple size={18} />}>
          Export CSV
        </Button>
      </div>

      <Card variant="dark" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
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
            placeholder="Search activity..."
            className="w-full min-h-[46px] rounded-full bg-[#1A1A1A] border border-white/10 pl-11 pr-4 text-[15px] text-[#F4F4F0] placeholder:text-[#6F6F6A]"
          />
        </div>
        <select
          aria-label="Filter by person"
          value={person}
          onChange={(e) => setPerson(e.target.value)}
          className="min-h-[46px] rounded-[12px] bg-[#1A1A1A] border border-white/10 px-3.5 text-[14px] text-[#F4F4F0]"
        >
          <option value="all">Everyone</option>
          <option value="Mohsin Zulfiqar">Mohsin Zulfiqar</option>
          <option value="Haroon">Haroon</option>
          <option value="System">System</option>
        </select>
        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="min-h-[46px] rounded-[12px] bg-[#1A1A1A] border border-white/10 px-3.5 text-[14px] text-[#F4F4F0]"
        >
          <option value="all">All categories</option>
          <option value="payments">Payments</option>
          <option value="members">Members</option>
          <option value="messages">Messages</option>
          <option value="settings">Settings & Close</option>
          <option value="security">Security</option>
        </select>
        <div className="flex gap-2">
          <DatePicker id="act-from" value={from} onChange={setFrom} />
          <DatePicker id="act-to" value={to} onChange={setTo} />
        </div>
      </Card>

      {grouped.length === 0 ? (
        <Card variant="dark">
          <EmptyState title="No matching activity entries." />
        </Card>
      ) : (
        <div className="space-y-5">
          {grouped.map(([day, items]) => (
            <Card key={day} variant="dark" className="space-y-3">
              <h2 className="text-[14px] font-semibold text-[#E6FF3F]">{formatHuman(day)}</h2>
              <div className="divide-y divide-white/[0.06]">
                {items.map((item) => (
                  <div key={item.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={item.user_name || 'System'} size={36} />
                      <p className="text-[14px] text-[#F4F4F0]">{item.summary}</p>
                    </div>
                    <span className="font-num text-[13px] text-[#6F6F6A] shrink-0">
                      {formatTimePK(item.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
