import React, { useRef } from 'react';
import { useGSAP } from '@gsap/react';
import { gsap, shouldReduceMotion } from '../../motion/gsap';

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'dark' | 'raised' | 'paper' | 'fire' | 'yellow';
  edgeGlow?: boolean;
}

export const Card: React.FC<CardProps> = ({
  variant = 'dark',
  edgeGlow = true,
  className = '',
  children,
  ...rest
}) => {
  const ref = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (!edgeGlow || variant === 'paper' || variant === 'yellow' || shouldReduceMotion()) return;
      const el = ref.current;
      if (!el) return;
      const fine = window.matchMedia?.('(pointer: fine)').matches ?? false;
      if (!fine) return;

      const setX = gsap.quickSetter(el, '--mx', 'px');
      const setY = gsap.quickSetter(el, '--my', 'px');

      const onMove = (e: MouseEvent) => {
        const rect = el.getBoundingClientRect();
        setX(e.clientX - rect.left);
        setY(e.clientY - rect.top);
      };
      el.addEventListener('mousemove', onMove, { passive: true });
      return () => el.removeEventListener('mousemove', onMove);
    },
    { dependencies: [edgeGlow, variant], scope: ref }
  );

  const variantCls: Record<NonNullable<CardProps['variant']>, string> = {
    dark: 'bg-[#121212] border border-white/[0.08] text-[#F4F4F0]',
    raised: 'bg-[#1A1A1A] border border-white/[0.08] text-[#F4F4F0]',
    paper: 'bg-[#F3F2EC] border border-black/5 text-[#0E0E0E] shadow-[0_20px_50px_rgba(0,0,0,0.12)]',
    fire: 'bg-[#121212] border border-white/[0.08] text-[#F4F4F0] overflow-hidden relative',
    yellow: 'bg-[#E6FF3F] border border-black/5 text-[#0E0E0E]',
  };

  return (
    <div
      ref={ref}
      className={`rounded-[24px] sm:rounded-[28px] p-4 sm:p-6 lg:p-7 transition-colors duration-200 ${variantCls[variant]} ${edgeGlow && variant !== 'paper' && variant !== 'yellow' ? 'card-edge-glow' : ''} ${className}`}
      {...rest}
    >
      {variant === 'fire' ? (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{ background: 'var(--grad-glow)' }}
          />
          <div
            aria-hidden="true"
            className="halftone-dots pointer-events-none absolute -right-10 -top-10 h-56 w-56 opacity-60"
          />
        </>
      ) : null}
      <div className={variant === 'fire' ? 'relative z-10' : undefined}>{children}</div>
    </div>
  );
};
