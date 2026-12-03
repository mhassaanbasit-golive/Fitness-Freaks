import React, { useEffect, useRef } from 'react';
import { X } from '@phosphor-icons/react';
import { useGSAP } from '@gsap/react';
import { gsap, shouldReduceMotion } from '../../motion/gsap';
import { useLenisScroll } from '../../motion/LenisProvider';
import { Button } from './Button';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmVariant?: 'primary' | 'danger';
  loading?: boolean;
  onConfirm?: () => void;
  children?: React.ReactNode;
}

export const Dialog: React.FC<DialogProps> = ({
  open,
  onClose,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  confirmVariant = 'primary',
  loading = false,
  onConfirm,
  children,
}) => {
  const { stop, start } = useLenisScroll();
  const overlayRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    stop();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      start();
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, stop, start]);

  useGSAP(
    () => {
      if (!open || shouldReduceMotion()) return;
      if (overlayRef.current) {
        gsap.fromTo(overlayRef.current, { opacity: 0 }, { opacity: 1, duration: 0.22, ease: 'power2.out' });
      }
      if (panelRef.current) {
        gsap.fromTo(
          panelRef.current,
          { opacity: 0, y: 16, scale: 0.96 },
          { opacity: 1, y: 0, scale: 1, duration: 0.3, ease: 'power3.out', clearProps: 'transform,opacity' }
        );
      }
    },
    { dependencies: [open] }
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div ref={overlayRef} onClick={onClose} className="fixed inset-0 bg-black/70 backdrop-blur-sm" />
      <div
        ref={panelRef}
        data-lenis-prevent
        className="relative z-10 w-full max-w-[460px] rounded-t-[28px] sm:rounded-[28px] bg-[#121212] border border-white/10 p-5 sm:p-7 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-7 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <h3 className="font-display text-[19px] sm:text-[20px] font-bold text-[#F4F4F0]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="min-h-[44px] min-w-[44px] -mt-2 -mr-2 rounded-full flex items-center justify-center text-[#A8A8A2] hover:text-[#F4F4F0] hover:bg-white/10 transition-colors"
          >
            <X weight="light" size={20} />
          </button>
        </div>

        {description ? <p className="mt-2.5 text-[15px] text-[#A8A8A2]">{description}</p> : null}
        {children ? <div className="mt-4">{children}</div> : null}

        {onConfirm ? (
          <div className="mt-6 flex items-center justify-end gap-3">
            <Button variant="ghost" onClick={onClose}>
              {cancelLabel}
            </Button>
            <Button variant={confirmVariant} loading={loading} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
};
