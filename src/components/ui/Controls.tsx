import React, { useLayoutEffect, useRef } from 'react';
import { Flip, shouldReduceMotion } from '../../motion/gsap';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, id, className = '', ...rest }, ref) => (
    <div>
      {label ? (
        <label htmlFor={id} className="block text-[14px] text-[#A8A8A2] mb-1.5">
          {label}
        </label>
      ) : null}
      <input
        ref={ref}
        id={id}
        className={`w-full min-h-[46px] rounded-[12px] bg-[#1A1A1A] border border-white/10 px-4 py-2.5 text-[15px] text-[#F4F4F0] placeholder:text-[#6F6F6A] focus:border-[#E6FF3F] focus:outline-none transition-colors ${className}`}
        {...rest}
      />
      {hint && !error ? <p className="mt-1.5 text-[13px] text-[#6F6F6A]">{hint}</p> : null}
      {error ? <p className="mt-1.5 text-[13px] text-[#FF3B1F]">{error}</p> : null}
    </div>
  )
);
Input.displayName = 'Input';

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, error, id, className = '', ...rest }, ref) => (
    <div>
      {label ? (
        <label htmlFor={id} className="block text-[14px] text-[#A8A8A2] mb-1.5">
          {label}
        </label>
      ) : null}
      <textarea
        ref={ref}
        id={id}
        className={`w-full rounded-[12px] bg-[#1A1A1A] border border-white/10 px-4 py-3 text-[15px] text-[#F4F4F0] placeholder:text-[#6F6F6A] focus:border-[#E6FF3F] focus:outline-none transition-colors ${className}`}
        {...rest}
      />
      {error ? <p className="mt-1.5 text-[13px] text-[#FF3B1F]">{error}</p> : null}
    </div>
  )
);
Textarea.displayName = 'Textarea';

export const Switch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  id?: string;
}> = ({ checked, onChange, label, description, id }) => (
  <div className="flex items-center justify-between gap-4 py-2">
    <div>
      <label htmlFor={id} className="text-[15px] font-medium text-[#F4F4F0] cursor-pointer">
        {label}
      </label>
      {description ? <p className="text-[13px] text-[#A8A8A2] mt-0.5">{description}</p> : null}
    </div>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors duration-200 ${
        checked ? 'bg-[#E6FF3F]' : 'bg-[#2A2A28]'
      }`}
    >
      <span
        className={`h-6 w-6 rounded-full transition-transform duration-200 ${
          checked ? 'translate-x-6 bg-[#0E0E0E]' : 'translate-x-0 bg-[#F4F4F0]'
        }`}
      />
    </button>
  </div>
);

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className = '',
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (val: T) => void;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const flipStateRef = useRef<Flip.FlipState | null>(null);

  useLayoutEffect(() => {
    if (!flipStateRef.current || shouldReduceMotion()) {
      flipStateRef.current = null;
      return;
    }
    Flip.from(flipStateRef.current, { duration: 0.28, ease: 'power2.inOut', absolute: false });
    flipStateRef.current = null;
  }, [value]);

  const handleSelect = (next: T) => {
    if (next === value) return;
    if (containerRef.current && !shouldReduceMotion()) {
      const pill = containerRef.current.querySelector('[data-flip-pill]');
      if (pill) flipStateRef.current = Flip.getState(pill);
    }
    onChange(next);
  };

  return (
    <div
      ref={containerRef}
      className={`inline-flex flex-wrap items-center gap-1 rounded-full bg-[#1A1A1A] p-1 border border-white/[0.08] ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => handleSelect(opt.value)}
            className={`relative min-h-[40px] rounded-full px-4 py-2 text-[14px] font-medium whitespace-nowrap shrink-0 transition-colors ${
              active ? 'text-[#0E0E0E]' : 'text-[#A8A8A2] hover:text-[#F4F4F0]'
            }`}
          >
            {active ? (
              <span
                data-flip-pill
                className="absolute inset-0 rounded-full bg-[#E6FF3F]"
                aria-hidden="true"
              />
            ) : null}
            <span className="relative z-10">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<{ value: T; label: string; count?: number }>;
  value: T;
  onChange: (val: T) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const flipRef = useRef<Flip.FlipState | null>(null);

  useLayoutEffect(() => {
    if (!flipRef.current || shouldReduceMotion()) {
      flipRef.current = null;
      return;
    }
    Flip.from(flipRef.current, { duration: 0.26, ease: 'power3.out', absolute: false });
    flipRef.current = null;
  }, [value]);

  const selectTab = (next: T) => {
    if (next === value) return;
    if (wrapRef.current && !shouldReduceMotion()) {
      const line = wrapRef.current.querySelector('[data-flip-tabline]');
      if (line) flipRef.current = Flip.getState(line);
    }
    onChange(next);
  };

  return (
    <div
      ref={wrapRef}
      className="flex items-center gap-5 sm:gap-6 border-b border-white/[0.08] overflow-x-auto no-scrollbar"
    >
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            onClick={() => selectTab(tab.value)}
            className={`relative min-h-[44px] py-3 text-[15px] font-medium whitespace-nowrap shrink-0 transition-colors ${
              active ? 'text-[#F4F4F0]' : 'text-[#A8A8A2] hover:text-[#F4F4F0]'
            }`}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined ? (
              <span className="ml-2 font-num text-[13px] text-[#A8A8A2]">{tab.count}</span>
            ) : null}
            {active ? (
              <span
                data-flip-tabline
                className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[#E6FF3F]"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
