import React, { useEffect, useRef, useState } from 'react';
import { readUIPrefs } from '../lib/prefs';
import { gsap, shouldReduceMotion } from './gsap';

export const CustomCursor: React.FC = () => {
  const dotRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const [enabled, setEnabled] = useState(false);
  const [hasMoved, setHasMoved] = useState(false);
  const [label, setLabel] = useState<string>('');
  const [mode, setMode] = useState<'default' | 'pointer' | 'open' | 'text'>('default');

  useEffect(() => {
    const mq = window.matchMedia?.('(pointer: fine) and (min-width: 1024px)');
    const computeEnabled = () => {
      const eligible = mq?.matches ?? false;
      const prefs = readUIPrefs();
      const active = eligible && prefs.customCursor && !shouldReduceMotion();
      setEnabled(active);
      document.body.classList.toggle('custom-cursor-active', active);
    };

    computeEnabled();
    window.addEventListener('ff-prefs-changed', computeEnabled);
    mq?.addEventListener?.('change', computeEnabled);

    return () => {
      document.body.classList.remove('custom-cursor-active');
      window.removeEventListener('ff-prefs-changed', computeEnabled);
      mq?.removeEventListener?.('change', computeEnabled);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const dot = dotRef.current;
    const ring = ringRef.current;
    if (!dot || !ring) return;

    const dotX = gsap.quickTo(dot, 'x', { duration: 0.08, ease: 'power3.out' });
    const dotY = gsap.quickTo(dot, 'y', { duration: 0.08, ease: 'power3.out' });
    const ringX = gsap.quickTo(ring, 'x', { duration: 0.6, ease: 'power3.out' });
    const ringY = gsap.quickTo(ring, 'y', { duration: 0.6, ease: 'power3.out' });

    const onMove = (e: PointerEvent) => {
      setHasMoved(true);
      dotX(e.clientX);
      dotY(e.clientY);
      ringX(e.clientX);
      ringY(e.clientY);

      const target = e.target as HTMLElement | null;
      if (!target) return;

      if (target.closest('input, textarea, select, [contenteditable="true"]')) {
        setMode('text');
        setLabel('');
      } else if (target.closest('[data-cursor="open"]')) {
        setMode('open');
        setLabel('Open');
      } else if (target.closest('a, button, [role="button"], label[for]')) {
        setMode('pointer');
        setLabel('');
      } else {
        setMode('default');
        setLabel('');
      }
    };

    const onDown = () => {
      gsap.to(ring, { scale: 0.82, duration: 0.14, ease: 'power2.out' });
    };
    const onUp = () => {
      gsap.to(ring, { scale: 1, duration: 0.2, ease: 'power2.out' });
    };
    const onLeave = () => {
      setHasMoved(false);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    document.documentElement.addEventListener('mouseleave', onLeave);

    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      document.documentElement.removeEventListener('mouseleave', onLeave);
    };
  }, [enabled]);

  if (!enabled) return null;

  const ringSize = mode === 'pointer' || mode === 'open' ? 72 : mode === 'text' ? 14 : 44;

  return (
    <>
      <div
        ref={dotRef}
        aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 z-[120] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white mix-blend-difference transition-opacity duration-150"
        style={{
          width: mode === 'text' ? 2 : 10,
          height: mode === 'text' ? 20 : 10,
          opacity: !hasMoved || mode === 'open' ? 0 : 1,
        }}
      />
      <div
        ref={ringRef}
        aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 z-[119] flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border transition-[width,height,border-color,background-color,opacity] duration-200 mix-blend-difference"
        style={{
          width: ringSize,
          height: ringSize,
          opacity: !hasMoved ? 0 : mode === 'text' ? 0.15 : 1,
          borderColor: mode === 'pointer' || mode === 'open' ? '#E6FF3F' : 'rgba(244,244,240,0.65)',
          backgroundColor: mode === 'open' ? 'rgba(230,255,63,0.18)' : 'transparent',
        }}
      >
        {label ? (
          <span className="text-[12px] font-medium text-[#E6FF3F] select-none">{label}</span>
        ) : null}
      </div>
    </>
  );
};
