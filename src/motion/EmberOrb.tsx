import React, { useRef } from 'react';
import { useGSAP } from '@gsap/react';
import { gsap, shouldReduceMotion } from './gsap';

interface EmberOrbProps {
  size?: number;
  className?: string;
}

export const EmberOrb: React.FC<EmberOrbProps> = ({ size = 260, className = '' }) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const orbRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (shouldReduceMotion()) return;
      const orb = orbRef.current;
      const wrap = wrapRef.current;
      if (!orb || !wrap) return;

      gsap.to(orb, {
        y: -10,
        duration: 3,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      });

      const fine = window.matchMedia?.('(pointer: fine)').matches ?? false;
      if (!fine) return;

      const xTo = gsap.quickTo(wrap, 'x', { duration: 0.9, ease: 'power3.out' });
      const yTo = gsap.quickTo(wrap, 'y', { duration: 0.9, ease: 'power3.out' });

      const onMove = (e: PointerEvent) => {
        const nx = (e.clientX / window.innerWidth - 0.5) * 10;
        const ny = (e.clientY / window.innerHeight - 0.5) * 10;
        xTo(nx);
        yTo(ny);
      };

      window.addEventListener('pointermove', onMove, { passive: true });
      return () => window.removeEventListener('pointermove', onMove);
    },
    { scope: wrapRef }
  );

  return (
    <div ref={wrapRef} aria-hidden="true" className={`relative select-none ${className}`}>
      <div
        className="halftone-dots pointer-events-none absolute -inset-16 opacity-80"
      />
      <div
        ref={orbRef}
        className="ember-orb relative"
        style={{ width: size, height: size }}
      />
    </div>
  );
};
