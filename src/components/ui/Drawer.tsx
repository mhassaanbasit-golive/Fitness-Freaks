import React, { useEffect, useRef } from 'react';
import { X } from '@phosphor-icons/react';
import { useGSAP } from '@gsap/react';
import { gsap, shouldReduceMotion } from '../../motion/gsap';
import { useLenisScroll } from '../../motion/LenisProvider';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  widthClass?: string;
  children: React.ReactNode;
}

export const Drawer: React.FC<DrawerProps> = ({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'sm:max-w-[520px]',
  children,
}) => {
  const overlayRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const dragStartY = useRef<number | null>(null);
  const { stop, start } = useLenisScroll();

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
      const overlay = overlayRef.current;
      const panel = panelRef.current;
      if (!overlay || !panel) return;
      const isMobile = window.innerWidth < 640;

      gsap.fromTo(overlay, { opacity: 0 }, { opacity: 1, duration: 0.24, ease: 'power2.out' });
      if (isMobile) {
        gsap.fromTo(panel, { y: 56, opacity: 0 }, { y: 0, opacity: 1, duration: 0.38, ease: 'power4.out', clearProps: 'transform,opacity' });
      } else {
        gsap.fromTo(panel, { x: 44, opacity: 0 }, { x: 0, opacity: 1, duration: 0.42, ease: 'power4.out', clearProps: 'transform,opacity' });
      }
    },
    { dependencies: [open] }
  );

  if (!open) return null;

  const onPointerDownHandle = (e: React.PointerEvent) => {
    dragStartY.current = e.clientY;
  };
  const onPointerMoveHandle = (e: React.PointerEvent) => {
    if (dragStartY.current === null || !panelRef.current) return;
    const dy = Math.max(0, e.clientY - dragStartY.current);
    gsap.set(panelRef.current, { y: dy });
  };
  const onPointerUpHandle = (e: React.PointerEvent) => {
    if (dragStartY.current === null || !panelRef.current) return;
    const dy = e.clientY - dragStartY.current;
    dragStartY.current = null;
    if (dy > 72) {
      onClose();
    } else {
      gsap.to(panelRef.current, { y: 0, duration: 0.28, ease: 'power3.out' });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-stretch sm:justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        ref={overlayRef}
        onClick={onClose}
        className="fixed inset-0 bg-black/65 backdrop-blur-sm"
      />
      <div
        ref={panelRef}
        data-lenis-prevent
        className={`relative z-10 w-full ${widthClass} max-h-[92dvh] sm:max-h-none sm:h-full bg-[#121212] border-t sm:border-t-0 sm:border-l border-white/10 rounded-t-[28px] sm:rounded-t-none sm:rounded-l-[36px] flex flex-col overflow-hidden`}
      >
        {/* Mobile drag handle */}
        <div
          className="sm:hidden flex justify-center pt-3 pb-1 touch-none cursor-grab active:cursor-grabbing"
          onPointerDown={onPointerDownHandle}
          onPointerMove={onPointerMoveHandle}
          onPointerUp={onPointerUpHandle}
        >
          <div className="h-1.5 w-11 rounded-full bg-white/25" />
        </div>

        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 pt-3 sm:pt-7 pb-4 border-b border-white/[0.08]">
          <div>
            <h2 className="font-display text-[20px] sm:text-[26px] font-bold text-[#F4F4F0]">{title}</h2>
            {subtitle ? <p className="mt-1 text-[14px] text-[#A8A8A2]">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#A8A8A2] hover:text-[#F4F4F0] hover:bg-white/10 transition-colors"
          >
            <X weight="light" size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))]" data-lenis-prevent>
          {children}
        </div>
      </div>
    </div>
  );
};
