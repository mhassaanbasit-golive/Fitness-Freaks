import React, { useEffect, useRef, useState } from 'react';
import { CalendarBlank, CaretLeft, CaretRight } from '@phosphor-icons/react';
import { formatHuman } from '../../lib/format';

interface DatePickerProps {
  label?: string;
  value: string;
  onChange: (dateStr: string) => void;
  min?: string;
  max?: string;
  error?: string;
  id?: string;
}

const WEEKDAYS_SHORT = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const DatePicker: React.FC<DatePickerProps> = ({
  label,
  value,
  onChange,
  min,
  max,
  error,
  id,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const initialDate = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '2026-12-02';
  const [viewYear, setViewYear] = useState(() => Number(initialDate.slice(0, 4)));
  const [viewMonth, setViewMonth] = useState(() => Number(initialDate.slice(5, 7)) - 1);

  useEffect(() => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      setViewYear(Number(value.slice(0, 4)));
      setViewMonth(Number(value.slice(5, 7)) - 1);
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const firstDayDow = (new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay() + 6) % 7; // 0=Mon..6=Sun
  const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(dt.getUTCFullYear());
    setViewMonth(dt.getUTCMonth());
  };

  return (
    <div ref={wrapRef} className="relative">
      {label ? (
        <label htmlFor={id} className="block text-[14px] text-[#A8A8A2] mb-1.5">
          {label}
        </label>
      ) : null}
      <button
        id={id}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full min-h-[46px] rounded-[12px] bg-[#1A1A1A] border border-white/10 px-4 py-2.5 text-left text-[15px] text-[#F4F4F0] flex items-center justify-between gap-3 hover:border-white/25 transition-colors"
      >
        <span className="font-num">{value ? formatHuman(value) : 'Pick a date'}</span>
        <CalendarBlank weight="light" size={18} className="text-[#A8A8A2] shrink-0" />
      </button>

      {error ? <p className="mt-1.5 text-[13px] text-[#FF3B1F]">{error}</p> : null}

      {open ? (
        <div className="absolute left-0 top-full mt-2 z-50 w-[300px] rounded-[20px] bg-[#161615] border border-white/15 p-4 shadow-2xl">
          <div className="flex items-center justify-between mb-3">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
              className="min-h-[36px] min-w-[36px] rounded-full flex items-center justify-center hover:bg-white/10 text-[#F4F4F0]"
            >
              <CaretLeft weight="regular" size={16} />
            </button>
            <span className="text-[14px] font-medium text-[#F4F4F0]">
              {MONTHS_LONG[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => shiftMonth(1)}
              className="min-h-[36px] min-w-[36px] rounded-full flex items-center justify-center hover:bg-white/10 text-[#F4F4F0]"
            >
              <CaretRight weight="regular" size={16} />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 mb-1">
            {WEEKDAYS_SHORT.map((w) => (
              <div key={w} className="text-center text-[13px] text-[#6F6F6A] py-1">
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: firstDayDow }).map((_, idx) => (
              <div key={`pad-${idx}`} />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const ymd = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
              const disabled = Boolean((min && ymd < min) || (max && ymd > max));
              const selected = ymd === value;
              return (
                <button
                  key={ymd}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    onChange(ymd);
                    setOpen(false);
                  }}
                  className={`h-9 w-9 rounded-full font-num text-[14px] flex items-center justify-center transition-colors ${
                    selected
                      ? 'bg-[#E6FF3F] text-[#0E0E0E] font-semibold'
                      : disabled
                        ? 'text-[#6F6F6A]/40 pointer-events-none'
                        : 'text-[#F4F4F0] hover:bg-white/10'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
};
