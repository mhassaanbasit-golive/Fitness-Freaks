import React, { useRef } from 'react';
import { useGSAP } from '@gsap/react';
import { gsap, shouldReduceMotion } from '../../motion/gsap';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'paper';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  magnetic?: boolean;
  icon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  magnetic = false,
  icon,
  children,
  className = '',
  disabled,
  type = 'button',
  ...rest
}) => {
  const ref = useRef<HTMLButtonElement>(null);

  useGSAP(
    () => {
      if (!magnetic || variant !== 'primary' || shouldReduceMotion()) return;
      const el = ref.current;
      if (!el) return;
      const fine = window.matchMedia?.('(pointer: fine)').matches ?? false;
      if (!fine) return;

      const xTo = gsap.quickTo(el, 'x', { duration: 0.35, ease: 'power3.out' });
      const yTo = gsap.quickTo(el, 'y', { duration: 0.35, ease: 'power3.out' });

      const onMove = (e: MouseEvent) => {
        const rect = el.getBoundingClientRect();
        const dx = ((e.clientX - (rect.left + rect.width / 2)) / rect.width) * 12;
        const dy = ((e.clientY - (rect.top + rect.height / 2)) / rect.height) * 10;
        xTo(Math.max(-8, Math.min(8, dx)));
        yTo(Math.max(-6, Math.min(6, dy)));
      };
      const onLeave = () => {
        xTo(0);
        yTo(0);
      };

      el.addEventListener('mousemove', onMove);
      el.addEventListener('mouseleave', onLeave);
      return () => {
        el.removeEventListener('mousemove', onMove);
        el.removeEventListener('mouseleave', onLeave);
      };
    },
    { dependencies: [magnetic, variant], scope: ref }
  );

  const variantClasses: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary: 'bg-[#E6FF3F] text-[#0E0E0E] hover:bg-[#C9E629] font-medium',
    secondary: 'bg-[#1A1A1A] text-[#F4F4F0] border border-white/10 hover:bg-[#242424] font-medium',
    ghost: 'bg-transparent text-[#A8A8A2] hover:text-[#F4F4F0] hover:bg-white/5 font-medium',
    danger: 'bg-[#FF3B1F] text-white hover:bg-[#E03118] font-medium',
    paper: 'bg-[#0E0E0E] text-[#F4F4F0] hover:bg-[#1E1E1E] font-medium',
  };

  const sizeClasses: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'min-h-[44px] px-4 py-2 text-[14px]',
    md: 'min-h-[44px] px-5 py-2.5 text-[14px]',
    lg: 'min-h-[52px] px-6 py-3 text-[15px]',
  };

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-full whitespace-nowrap shrink-0 transition-colors duration-200 active:scale-[0.97] disabled:opacity-45 disabled:pointer-events-none ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...rest}
    >
      {loading ? (
        <span className="inline-flex items-center gap-1" aria-hidden="true">
          <span className="h-1.5 w-1.5 rounded-full bg-current animate-bounce [animation-delay:-0.2s]" />
          <span className="h-1.5 w-1.5 rounded-full bg-current animate-bounce [animation-delay:-0.1s]" />
          <span className="h-1.5 w-1.5 rounded-full bg-current animate-bounce" />
        </span>
      ) : icon ? (
        <span className="shrink-0">{icon}</span>
      ) : null}
      {children ? <span>{children}</span> : null}
    </button>
  );
};
