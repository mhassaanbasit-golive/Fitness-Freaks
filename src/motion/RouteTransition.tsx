import React, { useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useGSAP } from '@gsap/react';
import { gsap, shouldReduceMotion } from './gsap';

export const RouteTransition: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pathname } = useLocation();
  const containerRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const el = containerRef.current;
      if (!el || shouldReduceMotion()) return;

      gsap.fromTo(
        el,
        { opacity: 0, y: 10 },
        { opacity: 1, y: 0, duration: 0.34, ease: 'expo.out', clearProps: 'transform,opacity' }
      );
    },
    { dependencies: [pathname], scope: containerRef }
  );

  return (
    <div key={pathname} ref={containerRef} className="w-full">
      {children}
    </div>
  );
};
