import React, { useEffect, useRef } from 'react';
import { shouldReduceMotion } from './gsap';

interface EqualizerBarsProps {
  count?: number;
  className?: string;
  height?: number;
}

export const EqualizerBars: React.FC<EqualizerBarsProps> = ({
  count = 56,
  className = '',
  height = 240,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const barsRef = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const reduce = shouldReduceMotion();
    if (reduce) {
      barsRef.current.forEach((bar, i) => {
        if (!bar) return;
        const base = 0.25 + 0.6 * Math.abs(Math.sin(i * 0.35 + 0.5));
        bar.style.transform = `scaleY(${base.toFixed(3)})`;
      });
      return;
    }

    let rafId = 0;
    let visible = true;
    let active = !document.hidden;

    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.01 }
    );
    observer.observe(el);

    const onVisibility = () => {
      active = !document.hidden;
    };
    document.addEventListener('visibilitychange', onVisibility);

    const startTime = performance.now();
    const render = (now: number) => {
      if (visible && active) {
        const t = (now - startTime) * 0.0012;
        for (let i = 0; i < count; i++) {
          const bar = barsRef.current[i];
          if (!bar) continue;
          const wave1 = Math.sin(t * 1.15 + i * 0.28);
          const wave2 = Math.cos(t * 0.72 - i * 0.19);
          const envelope = 0.3 + 0.7 * Math.sin(((i + 0.5) / count) * Math.PI);
          const scale = Math.max(0.14, Math.min(1, (0.48 + 0.24 * wave1 + 0.16 * wave2) * (0.45 + 0.55 * envelope)));
          bar.style.transform = `scaleY(${scale.toFixed(3)})`;
        }
      }
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [count]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`flex items-end gap-[3px] sm:gap-[5px] ${className}`}
      style={{
        height,
        maskImage: 'linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.88) 45%, #000 100%)',
        WebkitMaskImage: 'linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.88) 45%, #000 100%)',
      }}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          ref={(node) => {
            barsRef.current[idx] = node;
          }}
          className="flex-1 h-full origin-bottom rounded-t-full will-change-transform"
          style={{
            background: 'linear-gradient(180deg, #FF8A1F 0%, #FF5A1F 45%, #B3240B 88%, #160402 100%)',
            transform: 'scaleY(0.35)',
          }}
        />
      ))}
    </div>
  );
};
