import React, { useRef } from 'react';
import { useGSAP } from '@gsap/react';
import { gsap, SplitText, shouldReduceMotion } from './gsap';

interface SplitHeadlineProps {
  children: React.ReactNode;
  as?: 'h1' | 'h2' | 'div';
  className?: string;
}

export const SplitHeadline: React.FC<SplitHeadlineProps> = ({
  children,
  as: Tag = 'h1',
  className = '',
}) => {
  const ref = useRef<HTMLHeadingElement>(null);

  useGSAP(
    () => {
      const el = ref.current;
      if (!el || shouldReduceMotion()) return;

      const split = new SplitText(el, { type: 'lines', mask: 'lines' });
      gsap.from(split.lines, {
        yPercent: 110,
        opacity: 0,
        duration: 0.9,
        stagger: 0.08,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
        onComplete: () => {
          split.revert();
        },
      });
    },
    { scope: ref }
  );

  return (
    <Tag ref={ref as React.RefObject<HTMLHeadingElement>} className={`font-display ${className}`}>
      {children}
    </Tag>
  );
};
