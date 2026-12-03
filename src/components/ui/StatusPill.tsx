import React from 'react';

export type DerivedStatus = 'paid' | 'due_soon' | 'due_today' | 'overdue' | 'frozen' | 'inactive';

export const StatusPill: React.FC<{
  status: DerivedStatus;
  daysLate?: number;
  isPartial?: boolean;
  isTest?: boolean;
  promiseUntil?: string | null;
}> = ({ status, daysLate, isPartial, isTest, promiseUntil }) => {
  const map: Record<DerivedStatus, { label: string; cls: string }> = {
    paid: { label: 'Paid', cls: 'bg-[#E6FF3F] text-[#0E0E0E]' },
    due_soon: { label: 'Due soon', cls: 'border border-[#FF5A1F] text-[#FF8A1F] bg-transparent' },
    due_today: { label: 'Due today', cls: 'bg-[#FF5A1F] text-[#0E0E0E]' },
    overdue: {
      label: daysLate ? `Overdue ${daysLate} ${daysLate === 1 ? 'day' : 'days'}` : 'Overdue',
      cls: 'bg-[#FF3B1F] text-white',
    },
    frozen: { label: 'Frozen', cls: 'bg-[#2A2A28] text-[#A8A8A2]' },
    inactive: { label: 'Inactive', cls: 'border border-white/15 text-[#6F6F6A] bg-transparent' },
  };

  const item = map[status] ?? map.paid;

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <span
        className={`inline-flex items-center rounded-full px-3 py-1 text-[13px] font-medium leading-none whitespace-nowrap shrink-0 ${item.cls}`}
      >
        {item.label}
      </span>
      {isPartial ? (
        <span className="inline-flex items-center rounded-full border border-white/20 px-2.5 py-1 text-[13px] font-medium leading-none text-[#F4F4F0] whitespace-nowrap shrink-0">
          Partial
        </span>
      ) : null}
      {promiseUntil ? (
        <span className="inline-flex items-center rounded-full border border-[#FF8A1F]/40 px-2.5 py-1 text-[13px] leading-none text-[#FF8A1F] whitespace-nowrap shrink-0">
          Promised {promiseUntil}
        </span>
      ) : null}
      {isTest ? (
        <span className="inline-flex items-center rounded-full border border-dashed border-white/25 px-2.5 py-1 text-[13px] leading-none text-[#A8A8A2] whitespace-nowrap shrink-0">
          Test contact
        </span>
      ) : null}
    </div>
  );
};
