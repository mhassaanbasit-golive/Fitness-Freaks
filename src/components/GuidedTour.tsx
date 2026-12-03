import React, { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import { gsap, shouldReduceMotion } from '../motion/gsap';
import { Button } from './ui/Button';

interface TourStep {
  target: string;
  title: string;
  text: string;
}

const STEPS: TourStep[] = [
  {
    target: 'tour-today',
    title: 'Today',
    text: 'This is your home screen. Every morning, start here. It shows what needs you today.',
  },
  {
    target: 'tour-checklist',
    title: 'Do these now',
    text: 'These are your jobs for today, in order. When all three are done, the day is done.',
  },
  {
    target: 'tour-overdue',
    title: 'Overdue',
    text: 'These members are late. You see how many days, how much, and how many reminders they got.',
  },
  {
    target: 'tour-whatsapp',
    title: 'WhatsApp queue',
    text: 'Emails go out by themselves at 9 AM. WhatsApp messages are ready here. Tap Send and press send in WhatsApp.',
  },
  {
    target: 'tour-mark-paid',
    title: 'Mark paid',
    text: 'When someone pays, tap this button, pick the method, confirm. A thank-you message is made for you.',
  },
  {
    target: 'tour-close',
    title: 'Daily Close',
    text: 'Every night, confirm who paid and who did not. The owner gets a report every Sunday at 9 PM.',
  },
  {
    target: 'tour-guide',
    title: 'Guide',
    text: 'Forgot something? The Guide explains every part in plain words, including new device setup.',
  },
];

function findVisibleTourElement(target: string): HTMLElement | null {
  const candidates = Array.from(document.querySelectorAll(`[data-tour="${target}"]`)) as HTMLElement[];
  for (const el of candidates) {
    if (el.getClientRects().length === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

export const GuidedTour: React.FC<{
  active: boolean;
  onFinish: () => void;
}> = ({ active, onFinish }) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active) {
      setStepIdx(0);
      return;
    }

    const updateRect = () => {
      const step = STEPS[stepIdx];
      const el = findVisibleTourElement(step.target);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setRect(el.getBoundingClientRect());
      } else {
        setRect(null);
      }
    };

    const t = setTimeout(updateRect, 140);
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [active, stepIdx]);

  useEffect(() => {
    if (!active || !cardRef.current || shouldReduceMotion()) return;
    gsap.fromTo(
      cardRef.current,
      { opacity: 0, y: 12 },
      { opacity: 1, y: 0, duration: 0.25, ease: 'power3.out', clearProps: 'transform,opacity' }
    );
  }, [active, stepIdx]);

  if (!active) return null;

  const current = STEPS[stepIdx];

  const complete = async () => {
    try {
      await apiFetch('/api/auth/tour-done', { method: 'POST' });
    } catch {
      // ignore
    }
    onFinish();
  };

  return (
    <div className="fixed inset-0 z-[105]" role="dialog" aria-modal="true" aria-label="Portal guide tour">
      {/* Dark backdrop with soft cutout */}
      <div
        className="fixed inset-0 bg-black/75 transition-all duration-300"
        style={
          rect
            ? {
                clipPath: `polygon(0% 0%, 0% 100%, ${Math.max(0, rect.left - 8)}px 100%, ${Math.max(0, rect.left - 8)}px ${Math.max(0, rect.top - 8)}px, ${rect.right + 8}px ${Math.max(0, rect.top - 8)}px, ${rect.right + 8}px ${rect.bottom + 8}px, ${Math.max(0, rect.left - 8)}px ${rect.bottom + 8}px, ${Math.max(0, rect.left - 8)}px 100%, 100% 100%, 100% 0%)`,
              }
            : undefined
        }
      />

      {rect ? (
        <div
          className="pointer-events-none fixed rounded-[24px] border-2 border-[#E6FF3F] transition-all duration-300"
          style={{
            left: Math.max(4, rect.left - 8),
            top: Math.max(4, rect.top - 8),
            width: Math.min(window.innerWidth - 8, rect.width + 16),
            height: rect.height + 16,
          }}
        />
      ) : null}

      <div
        ref={cardRef}
        className="fixed bottom-24 sm:bottom-10 left-1/2 -translate-x-1/2 w-[calc(100vw-24px)] max-w-[440px] rounded-[28px] bg-[#121212] border border-white/15 p-5 sm:p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between text-[13px] text-[#A8A8A2]">
          <span>
            Step {stepIdx + 1} of {STEPS.length}
          </span>
          <span className="font-medium text-[#E6FF3F]">{current.title}</span>
        </div>
        <p className="mt-2.5 text-[15px] sm:text-[16px] leading-relaxed text-[#F4F4F0]">{current.text}</p>
        <div className="mt-5 flex items-center justify-between gap-3">
          <Button variant="ghost" size="sm" onClick={complete}>
            Skip
          </Button>
          <div className="flex items-center gap-2">
            {stepIdx > 0 ? (
              <Button variant="secondary" size="sm" onClick={() => setStepIdx((i) => i - 1)}>
                Back
              </Button>
            ) : null}
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                if (stepIdx < STEPS.length - 1) setStepIdx((i) => i + 1);
                else complete();
              }}
            >
              {stepIdx < STEPS.length - 1 ? 'Next' : 'Finish'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
