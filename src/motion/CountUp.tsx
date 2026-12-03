import React, { useEffect, useRef, useState } from 'react';
import { gsap, ScrollTrigger, shouldReduceMotion } from './gsap';

interface CountUpProps {
  value: number;
  prefix?: string;
  suffix?: string;
  className?: string;
  prefixClassName?: string;
  suffixClassName?: string;
}

export const CountUp: React.FC<CountUpProps> = ({
  value,
  prefix = '',
  suffix = '',
  className = '',
  prefixClassName = 'text-[#A8A8A2]',
  suffixClassName = 'text-[#A8A8A2]',
}) => {
  const elRef = useRef<HTMLSpanElement>(null);
  const currentRef = useRef(0);
  const hasEnteredRef = useRef(false);
  const [display, setDisplay] = useState(() => (shouldReduceMotion() ? value : 0));

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;

    if (shouldReduceMotion()) {
      currentRef.current = value;
      setDisplay(value);
      return;
    }

    const tweenTo = (target: number, duration: number) => {
      const obj = { val: currentRef.current };
      gsap.to(obj, {
        val: target,
        duration,
        ease: 'power3.out',
        onUpdate: () => {
          currentRef.current = obj.val;
          setDisplay(Math.round(obj.val));
        },
        onComplete: () => {
          currentRef.current = target;
          setDisplay(target);
        },
      });
    };

    if (!hasEnteredRef.current) {
      const st = ScrollTrigger.create({
        trigger: el,
        start: 'top 92%',
        once: true,
        onEnter: () => {
          hasEnteredRef.current = true;
          tweenTo(value, 1.4);
        },
      });
      return () => st.kill();
    } else {
      tweenTo(value, 0.6);
    }
  }, [value]);

  return (
    <span ref={elRef} className={`font-num inline-flex items-baseline ${className}`}>
      {prefix ? (
        <span className={`mr-1.5 align-top text-[0.4em] font-normal ${prefixClassName}`}>{prefix}</span>
      ) : null}
      <span>{Math.round(display).toLocaleString('en-US')}</span>
      {suffix ? (
        <span className={`ml-1 text-[0.42em] font-normal ${suffixClassName}`}>{suffix}</span>
      ) : null}
    </span>
  );
};
