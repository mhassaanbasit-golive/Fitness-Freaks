import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DownloadSimple, MagnifyingGlass, Plus, UploadSimple, WhatsappLogo } from '@phosphor-icons/react';
import { apiFetch } from '../lib/api';
import { formatPhoneLocal, formatRs, formatShortDate, whatsappDigits } from '../lib/format';
import { usePortal } from '../components/PortalContext';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/Feedback';
import { StatusPill, type DerivedStatus } from '../components/ui/StatusPill';
import { useToast } from '../components/ui/Toast';

interface MemberListItem {
  id: string;
  member_code: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  has_photo: boolean;
  join_date: string;
  status: string;
  derived: {
    derivedStatus: DerivedStatus;
    daysLate: number;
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

interface MembersResponse {
  members: MemberListItem[];
  counts: {
    all: number;
    overdue: number;
    due_today: number;
    due_soon: number;
    paid: number;
    partial: number;
    frozen: number;
    inactive: number;
  };
}

const ROW_HEIGHT = 76;

export const MembersPage: React.FC = () => {
  const { openMarkPaid, openMemberForm } = usePortal();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') ?? 'all');
  const [sortBy, setSortBy] = useState(searchParams.get('sort') ?? 'due_date');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [scrollTop, setScrollTop] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const paramStatus = searchParams.get('status');
    if (paramStatus && paramStatus !== statusFilter) {
      setStatusFilter(paramStatus);
    }
  }, [searchParams, statusFilter]);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['members'],
    queryFn: () => apiFetch<MembersResponse>('/api/members'),
  });

  const filtered = useMemo(() => {
    const raw = data?.members ?? [];
    const q = search.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');

    let list = raw.filter((m) => {
      if (statusFilter !== 'all') {
        if (statusFilter === 'partial') {
          if (!m.derived.isPartial) return false;
        } else if (statusFilter === 'frozen' || statusFilter === 'inactive') {
          if (m.status !== statusFilter) return false;
        } else if (m.derived.derivedStatus !== statusFilter) {
          return false;
        }
      }
      if (!q) return true;
      if (m.full_name.toLowerCase().includes(q)) return true;
      if (m.member_code.toLowerCase().includes(q)) return true;
      if (m.email && m.email.toLowerCase().includes(q)) return true;
      if (digits && m.phone) {
        const pd = m.phone.replace(/\D/g, '');
        const ld = pd.startsWith('92') ? '0' + pd.slice(2) : pd;
        if (pd.includes(digits) || ld.includes(digits)) return true;
      }
      return false;
    });

    list = [...list].sort((a, b) => {
      if (sortBy === 'name') return a.full_name.localeCompare(b.full_name);
      if (sortBy === 'days_late') return b.derived.daysLate - a.derived.daysLate || a.full_name.localeCompare(b.full_name);
      if (sortBy === 'join_date') return b.join_date.localeCompare(a.join_date);
      const da = a.derived.nextDueDate ?? '9999-12-31';
      const dbDate = b.derived.nextDueDate ?? '9999-12-31';
      return da.localeCompare(dbDate) || a.full_name.localeCompare(b.full_name);
    });

    return list;
  }, [data?.members, search, statusFilter, sortBy]);

  const updateFilter = (nextStatus: string) => {
    setStatusFilter(nextStatus);
    const next = new URLSearchParams(searchParams);
    if (nextStatus === 'all') next.delete('status');
    else next.set('status', nextStatus);
    setSearchParams(next, { replace: true });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filtered.length) setSelectedIds([]);
    else setSelectedIds(filtered.map((m) => m.id));
  };

  const handleExportSelectedCsv = () => {
    const selected = filtered.filter((m) => selectedIds.includes(m.id));
    const lines = [
      ['Code', 'Name', 'Phone', 'Email', 'Status', 'Balance'].join(','),
      ...selected.map((m) =>
        [
          m.member_code,
          `"${m.full_name.replace(/"/g, '""')}"`,
          m.phone ?? '',
          m.email ?? '',
          m.derived.derivedStatus,
          m.derived.balance,
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'selected-members.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBatchWhatsApp = () => {
    const selected = filtered.filter((m) => selectedIds.includes(m.id) && m.phone);
    if (selected.length === 0) {
      showToast({ message: 'Selected members do not have phone numbers.', tone: 'danger' });
      return;
    }
    const first = selected[0];
    const text = `Hi ${first.full_name.split(' ')[0]}, quick check-in from Fitness Freaks.`;
    window.open(`https://wa.me/${whatsappDigits(first.phone)}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    showToast({
      message: `Opened WhatsApp for ${first.full_name}. For multiple reminders, use the Messages queue.`,
    });
  };

  const useVirtual = filtered.length > 80;
  const visibleSlice = useMemo(() => {
    if (!useVirtual) return { items: filtered, topPad: 0, bottomPad: 0 };
    const viewportH = 620;
    const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 5);
    const visibleCount = Math.ceil(viewportH / ROW_HEIGHT) + 10;
    const endIdx = Math.min(filtered.length, startIdx + visibleCount);
    return {
      items: filtered.slice(startIdx, endIdx),
      topPad: startIdx * ROW_HEIGHT,
      bottomPad: Math.max(0, (filtered.length - endIdx) * ROW_HEIGHT),
    };
  }, [filtered, scrollTop, useVirtual]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-14 w-72" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-96 w-full rounded-[28px]" />
      </div>
    );
  }

  if (error || !data) {
    return <ErrorState message={(error as Error)?.message ?? 'Could not load members.'} onRetry={() => refetch()} />;
  }

  const filterOptions = [
    { id: 'all', label: 'All', count: data.counts.all },
    { id: 'overdue', label: 'Overdue', count: data.counts.overdue },
    { id: 'due_today', label: 'Due today', count: data.counts.due_today },
    { id: 'due_soon', label: 'Due soon', count: data.counts.due_soon },
    { id: 'paid', label: 'Paid', count: data.counts.paid },
    { id: 'partial', label: 'Partial', count: data.counts.partial },
    { id: 'frozen', label: 'Frozen', count: data.counts.frozen },
    { id: 'inactive', label: 'Inactive', count: data.counts.inactive },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] sm:text-[36px] font-bold text-[#F4F4F0]">
            Members <span className="font-num text-[#A8A8A2] font-normal">({data.counts.all})</span>
          </h1>
          <p className="mt-1 text-[14px] text-[#A8A8A2]">Every Boys Section member and current fee standing</p>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <Link to="/members/import" className="flex-1 sm:flex-none">
            <Button variant="secondary" size="md" className="w-full sm:w-auto" icon={<UploadSimple weight="light" size={18} />}>
              Import
            </Button>
          </Link>
          <Button
            variant="primary"
            size="md"
            magnetic
            className="flex-1 sm:flex-none"
            onClick={() => openMemberForm(null)}
            icon={<Plus weight="regular" size={18} />}
          >
            Add member
          </Button>
        </div>
      </div>

      {/* Search + Sort + Filter strip */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1 min-w-0">
            <MagnifyingGlass
              weight="light"
              size={18}
              className="absolute left-4 top-1/2 -translate-y-1/2 text-[#A8A8A2]"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, code, phone, or email..."
              className="w-full min-h-[46px] rounded-full bg-[#121212] border border-white/[0.08] pl-11 pr-4 text-[15px] text-[#F4F4F0] placeholder:text-[#6F6F6A] focus:border-[#E6FF3F] focus:outline-none"
            />
          </div>

          <select
            aria-label="Sort members"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="w-full sm:w-auto min-h-[46px] rounded-full bg-[#121212] border border-white/[0.08] px-4 text-[14px] text-[#F4F4F0] focus:border-[#E6FF3F] focus:outline-none"
          >
            <option value="due_date">Sort: Due date</option>
            <option value="days_late">Sort: Days late</option>
            <option value="name">Sort: Name</option>
            <option value="join_date">Sort: Join date</option>
          </select>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 pb-1 sm:mx-0 sm:px-0 sm:pb-0 sm:flex-wrap">
          {filterOptions.map((opt) => {
            const active = statusFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateFilter(opt.id)}
                className={`min-h-[40px] rounded-full px-4 py-1.5 text-[14px] font-medium whitespace-nowrap shrink-0 transition-colors border ${
                  active
                    ? 'bg-[#E6FF3F] text-[#0E0E0E] border-[#E6FF3F]'
                    : 'bg-[#121212] text-[#A8A8A2] border-white/[0.08] hover:text-[#F4F4F0]'
                }`}
              >
                {opt.label} <span className="font-num ml-1 opacity-75">{opt.count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card variant="dark">
          <EmptyState
            title="No members match this filter."
            actionLabel={statusFilter !== 'all' || search ? 'Show all members' : 'Add your first member'}
            onAction={() => {
              if (statusFilter !== 'all' || search) {
                setSearch('');
                updateFilter('all');
              } else {
                openMemberForm(null);
              }
            }}
          />
        </Card>
      ) : (
        <>
          {/* Desktop table */}
          <Card variant="dark" className="hidden md:block p-0 overflow-hidden">
            <div
              ref={containerRef}
              onScroll={useVirtual ? (e) => setScrollTop(e.currentTarget.scrollTop) : undefined}
              className={useVirtual ? 'max-h-[640px] overflow-y-auto' : undefined}
            >
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-[#161615] border-b border-white/[0.08] text-[13px] text-[#A8A8A2]">
                  <tr>
                    <th className="py-3.5 pl-6 pr-2 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all"
                        checked={selectedIds.length === filtered.length && filtered.length > 0}
                        onChange={toggleSelectAll}
                        className="h-4 w-4 accent-[#E6FF3F]"
                      />
                    </th>
                    <th className="py-3.5 px-3 font-medium">Member</th>
                    <th className="py-3.5 px-3 font-medium">Phone</th>
                    <th className="py-3.5 px-3 font-medium">Status</th>
                    <th className="py-3.5 px-3 font-medium">Due date</th>
                    <th className="py-3.5 px-3 font-medium text-right">Balance</th>
                    <th className="py-3.5 px-3 font-medium text-right">Reminders</th>
                    <th className="py-3.5 pl-3 pr-6 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {visibleSlice.topPad > 0 ? (
                    <tr>
                      <td colSpan={8} style={{ height: visibleSlice.topPad }} />
                    </tr>
                  ) : null}
                  {visibleSlice.items.map((m) => (
                    <tr key={m.id} className="hover:bg-white/[0.025] transition-colors">
                      <td className="py-3.5 pl-6 pr-2">
                        <input
                          type="checkbox"
                          aria-label={`Select ${m.full_name}`}
                          checked={selectedIds.includes(m.id)}
                          onChange={() => toggleSelect(m.id)}
                          className="h-4 w-4 accent-[#E6FF3F]"
                        />
                      </td>
                      <td className="py-3.5 px-3">
                        <Link to={`/members/${m.id}`} className="flex items-center gap-3 group">
                          <Avatar
                            memberId={m.id}
                            memberCode={m.member_code}
                            name={m.full_name}
                            hasPhoto={m.has_photo}
                            size={42}
                          />
                          <div>
                            <div className="text-[15px] font-medium text-[#F4F4F0] group-hover:text-[#E6FF3F]">
                              {m.full_name}
                            </div>
                            <div className="text-[13px] text-[#6F6F6A]">{m.member_code}</div>
                          </div>
                        </Link>
                      </td>
                      <td className="py-3.5 px-3 font-num text-[14px] text-[#A8A8A2]">
                        {formatPhoneLocal(m.phone) || '—'}
                      </td>
                      <td className="py-3.5 px-3">
                        <StatusPill
                          status={m.derived.derivedStatus}
                          daysLate={m.derived.daysLate}
                          isPartial={m.derived.isPartial}
                        />
                      </td>
                      <td className="py-3.5 px-3 font-num text-[14px] text-[#F4F4F0]">
                        {m.derived.nextDueDate ? formatShortDate(m.derived.nextDueDate) : '—'}
                      </td>
                      <td className="py-3.5 px-3 font-num text-[15px] font-medium text-right text-[#F4F4F0]">
                        {m.derived.balance > 0 ? formatRs(m.derived.balance) : 'Rs 0'}
                      </td>
                      <td className="py-3.5 px-3 font-num text-[14px] text-right text-[#A8A8A2]">
                        {m.msgStats.totalSent}
                      </td>
                      <td className="py-3.5 pl-3 pr-6 text-right">
                        <Button variant="secondary" size="sm" onClick={() => openMarkPaid(m.id)}>
                          Mark paid
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {visibleSlice.bottomPad > 0 ? (
                    <tr>
                      <td colSpan={8} style={{ height: visibleSlice.bottomPad }} />
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Mobile cards */}
          <div className="md:hidden space-y-3">
            {filtered.map((m) => (
              <Card key={m.id} variant="dark" className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <Link to={`/members/${m.id}`} className="flex items-center gap-3 min-w-0 flex-1">
                    <Avatar
                      memberId={m.id}
                      memberCode={m.member_code}
                      name={m.full_name}
                      hasPhoto={m.has_photo}
                      size={46}
                    />
                    <div className="min-w-0">
                      <p className="text-[16px] font-medium text-[#F4F4F0] truncate">{m.full_name}</p>
                      <p className="text-[13px] text-[#A8A8A2]">
                        {m.member_code} · {formatPhoneLocal(m.phone)}
                      </p>
                    </div>
                  </Link>
                  <StatusPill
                    status={m.derived.derivedStatus}
                    daysLate={m.derived.daysLate}
                    isPartial={m.derived.isPartial}
                  />
                </div>
                <div className="mt-4 pt-3 border-t border-white/[0.06] flex items-center justify-between gap-3">
                  <div className="text-[14px] text-[#A8A8A2]">
                    {m.derived.balance > 0 ? (
                      <>
                        Owes <span className="font-num font-semibold text-[#F4F4F0]">{formatRs(m.derived.balance)}</span>
                      </>
                    ) : (
                      <>Next: {m.derived.nextDueDate ? formatShortDate(m.derived.nextDueDate) : '—'}</>
                    )}
                  </div>
                  <Button variant="primary" size="sm" onClick={() => openMarkPaid(m.id)}>
                    Mark paid
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Multi-select floating bar */}
      {selectedIds.length > 0 ? (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100vw-24px)] sm:w-auto max-w-[520px] rounded-[24px] sm:rounded-full bg-[#161615] border border-white/15 px-4 sm:px-5 py-2.5 shadow-2xl flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
          <span className="text-[14px] font-medium text-[#F4F4F0]">{selectedIds.length} selected</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleBatchWhatsApp}
            icon={<WhatsappLogo weight="light" size={16} />}
          >
            WhatsApp
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleExportSelectedCsv}
            icon={<DownloadSimple weight="light" size={16} />}
          >
            Export CSV
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setSelectedIds([])}>
            Clear
          </Button>
        </div>
      ) : null}
    </div>
  );
};
