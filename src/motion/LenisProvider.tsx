import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import Lenis from 'lenis';
import { readUIPrefs } from '../lib/prefs';
import { gsap, ScrollTrigger, shouldReduceMotion } from './gsap';

interface LenisContextValue {
  stop: () => void;
  start: () => void;
  scrollTo: (target: number | HTMLElement) => void;
}

const LenisContext = createContext<LenisContextValue>({
  stop: () => undefined,
  start: () => undefined,
  scrollTo: () => undefined,
});

export function useLenisScroll() {
  return useContext(LenisContext);
}

export const LenisProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const lenisRef = useRef<Lenis | null>(null);
  const lockCountRef = useRef(0);
  const [reduceMotion, setReduceMotion] = useState(() => shouldReduceMotion());

  useEffect(() => {
    const onPrefChange = () => setReduceMotion(shouldReduceMotion());
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    mq.addEventListener?.('change', onPrefChange);
    window.addEventListener('ff-prefs-changed', onPrefChange);
    return () => {
      mq.removeEventListener?.('change', onPrefChange);
      window.removeEventListener('ff-prefs-changed', onPrefChange);
    };
  }, []);

  useEffect(() => {
    const isTouch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
    if (reduceMotion || isTouch || readUIPrefs().reduceMotion) {
      lenisRef.current?.destroy();
      lenisRef.current = null;
      return;
    }

    const lenis = new Lenis({
      lerp: 0.085,
      wheelMultiplier: 0.9,
      smoothWheel: true,
      syncTouch: false,
      autoRaf: false,
    });
    lenisRef.current = lenis;

    lenis.on('scroll', ScrollTrigger.update);

    const tick = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(tick);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [reduceMotion]);

  const stop = useCallback(() => {
    lockCountRef.current += 1;
    lenisRef.current?.stop();
  }, []);

  const start = useCallback(() => {
    lockCountRef.current = Math.max(0, lockCountRef.current - 1);
    if (lockCountRef.current === 0) {
      lenisRef.current?.start();
    }
  }, []);

  const scrollTo = useCallback((target: number | HTMLElement) => {
    if (lenisRef.current) {
      lenisRef.current.scrollTo(target);
    } else if (typeof target === 'number') {
      window.scrollTo({ top: target, behavior: 'auto' });
    } else {
      target.scrollIntoView();
    }
  }, []);

  return <LenisContext.Provider value={{ stop, start, scrollTo }}>{children}</LenisContext.Provider>;
};
