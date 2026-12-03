import React, { useState } from 'react';
import { Warning } from '@phosphor-icons/react';
import { formatRs } from '../../lib/format';
import { Button } from './Button';

export const ProgressRing: React.FC<{
  value: number;
  max: number;
  size?: number;
  strokeWidth?: number;
}> = ({ value, max, size = 76, strokeWidth = 7 }) => {
  const safeMax = Math.max(1, max);
  const ratio = Math.min(1, Math.max(0, value / safeMax));
  const r = (size - strokeWidth) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - ratio);

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(255,255,255,0.1)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#E6FF3F"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          className="transition-[stroke-dashoffset] duration-500 ease-out"
        />
      </svg>
      <span className="font-num absolute text-[15px] font-semibold text-[#F4F4F0]">
        {value}/{max}
      </span>
    </div>
  );
};

export const ProgressBar: React.FC<{ value: number; max: number; className?: string }> = ({
  value,
  max,
  className = '',
}) => {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className={`h-2.5 w-full rounded-full bg-white/10 overflow-hidden ${className}`}>
      <div
        className="h-full rounded-full bg-[#E6FF3F] transition-[width] duration-500 ease-out"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
};

export const Skeleton: React.FC<{ className?: string }> = ({ className = 'h-6 w-full' }) => (
  <div className={`skeleton-shimmer rounded-2xl ${className}`} aria-hidden="true" />
);

export const EmptyState: React.FC<{
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, actionLabel, onAction }) => (
  <div className="flex flex-col items-center justify-center py-12 px-6 text-center">
    <p className="text-[15px] text-[#A8A8A2]">{title}</p>
    {actionLabel && onAction ? (
      <Button variant="secondary" size="sm" onClick={onAction} className="mt-4">
        {actionLabel}
      </Button>
    ) : null}
  </div>
);

export const ErrorState: React.FC<{
  message: string;
  onRetry?: () => void;
}> = ({ message, onRetry }) => (
  <div className="rounded-[28px] bg-[#121212] border border-[#FF3B1F]/30 p-8 text-center">
    <Warning weight="light" size={28} className="mx-auto text-[#FF5A1F]" />
    <p className="mt-3 text-[15px] text-[#F4F4F0]">{message}</p>
    {onRetry ? (
      <Button variant="secondary" size="sm" onClick={onRetry} className="mt-4">
        Try again
      </Button>
    ) : null}
  </div>
);

export const RevenueBars: React.FC<{
  data: Array<{ month: string; label: string; amount: number }>;
}> = ({ data }) => {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const maxVal = Math.max(5000, ...data.map((d) => d.amount));

  return (
    <div className="relative pt-8">
      <div className="grid grid-cols-6 gap-3 items-end h-[180px]">
        {data.map((item, idx) => {
          const ratio = item.amount / maxVal;
          const barH = Math.max(12, Math.round(ratio * 140));
          const isHovered = activeIndex === idx;
          const isLatest = idx === data.length - 1;
          const highlighted = isHovered || (activeIndex === null && isLatest);

          return (
            <button
              key={item.month}
              type="button"
              onMouseEnter={() => setActiveIndex(idx)}
              onMouseLeave={() => setActiveIndex(null)}
              onClick={() => setActiveIndex(idx === activeIndex ? null : idx)}
              aria-label={`${item.label}: ${formatRs(item.amount)}`}
              className="group relative flex flex-col items-center justify-end h-full focus:outline-none"
            >
              {highlighted ? (
                <div className="absolute -top-7 left-1/2 -translate-x-1/2 rounded-full bg-[#0E0E0E] px-2.5 py-1 text-[13px] font-num font-medium text-[#E6FF3F] whitespace-nowrap z-10 shadow-md">
                  {formatRs(item.amount)}
                </div>
              ) : null}
              <div
                className={`w-full max-w-[44px] rounded-2xl transition-all duration-300 origin-bottom ${
                  highlighted ? 'bg-[#0E0E0E] -translate-y-1' : 'bg-[#0E0E0E]/20 group-hover:bg-[#0E0E0E]/45'
                }`}
                style={{ height: barH }}
              />
              <span className="mt-2.5 text-[13px] font-medium text-[#0E0E0E]/75">{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
