import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck,
  CheckCircle,
  CurrencyCircleDollar,
  DeviceMobile,
  DownloadSimple,
  ShareNetwork,
  Sparkle,
  Sun,
  X,
} from '@phosphor-icons/react';
import { useGSAP } from '@gsap/react';
import { detectDevicePlatform } from '../lib/deviceGuide';
import { usePWAInstall } from '../lib/pwa';
import { gsap, shouldReduceMotion } from '../motion/gsap';
import { useLenisScroll } from '../motion/LenisProvider';
import { Button } from './ui/Button';

interface NewDeviceGuideModalProps {
  open: boolean;
  userName: string;
  onClose: () => void;
  onStartTour: () => void;
}

export const NewDeviceGuideModal: React.FC<NewDeviceGuideModalProps> = ({
  open,
  userName,
  onClose,
  onStartTour,
}) => {
  const [step, setStep] = useState(0);
  const { stop, start } = useLenisScroll();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const slideRef = useRef<HTMLDivElement>(null);
  const touchStartX = useRef<number | null>(null);

  const platform = useMemo(
    () => (typeof navigator !== 'undefined' ? detectDevicePlatform(navigator.userAgent) : 'desktop'),
    []
  );

  useEffect(() => {
    if (!open) return;
    setStep(0);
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
      if (!open || !slideRef.current || shouldReduceMotion()) return;
      gsap.fromTo(
        slideRef.current,
        { opacity: 0, y: 10 },
        { opacity: 1, y: 0, duration: 0.28, ease: 'power3.out', clearProps: 'transform,opacity' }
      );
    },
    { dependencies: [open, step] }
  );

  if (!open) return null;

  const firstName = userName.split(/\s+/)[0] || 'Team';

  const slides = [
    {
      badge: 'New device setup',
      icon: Sun,
      title: `Morning routine for ${firstName}`,
      lead: 'Every morning takes two minutes. Open Today and work through the three short jobs in order.',
      bullets: [
        'Check Overdue members — oldest unpaid fees sit at the top.',
        'Open Messages to tap Send on any ready WhatsApp reminders.',
        'Automatic emails send by themselves at 9:00 AM PK time.',
      ],
    },
    {
      badge: 'Collecting fees',
      icon: CurrencyCircleDollar,
      title: 'One tap when someone pays',
      lead: 'Tap the yellow + button on mobile (or Mark paid on desktop) from any screen.',
      bullets: [
        'Pick the member, confirm Cash, Easypaisa, JazzCash, or Bank.',
        'The paid cycle updates immediately — partial and advance fees are handled cleanly.',
        'A thank-you email sends automatically and a WhatsApp message is ready for one tap.',
      ],
    },
    {
      badge: 'Nightly & weekly',
      icon: CalendarCheck,
      title: 'Close each night cleanly',
      lead: 'Before locking up, spend one minute on Daily Close so the record stays accurate.',
      bullets: [
        'Confirm Paid, Unpaid, or Will pay on... for members due today.',
        'Promised dates pause nagging reminders until the promised day.',
        'Every Sunday at 9:00 PM PK, the owner gets a full weekly report.',
      ],
    },
    {
      badge: platform === 'desktop' ? 'Desktop shortcut' : 'Phone app setup',
      icon: DeviceMobile,
      title: isInstalled ? 'Already installed on this device' : 'Add Fitness Freaks to this device',
      lead:
        platform === 'ios' || isIOS
          ? 'Save the portal to your iPhone Home Screen so it opens full-screen like a native app.'
          : platform === 'android'
            ? 'Install the portal onto your phone home screen for instant one-tap opening.'
            : 'Pin or install this browser app on the reception PC for one-click daily access.',
      bullets:
        platform === 'ios' || isIOS
          ? [
              '1. Tap the Share icon at the bottom of Safari.',
              '2. Scroll down and choose "Add to Home Screen".',
              '3. Tap Add — your sign-in stays active on this phone.',
            ]
          : platform === 'android'
            ? [
                'Tap "Install app" below or open the Chrome menu (3 dots).',
                'Choose "Install app" or "Add to Home screen".',
                'Your session stays signed in for quick front-desk use.',
              ]
            : [
                'Use the Install icon in the top bar or browser address bar.',
                'Press "/" anytime to jump straight to any member.',
                'Press "p" to record a fee or "n" to add a new member.',
              ],
    },
  ];

  const current = slides[step];
  const Icon = current.icon;
  const isLast = step === slides.length - 1;

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
    touchStartX.current = null;
    if (dx < -48 && step < slides.length - 1) setStep((s) => s + 1);
    if (dx > 48 && step > 0) setStep((s) => s - 1);
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 ff-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="New device quick guide"
    >
      <div onClick={onClose} className="fixed inset-0 bg-black/75 backdrop-blur-sm" />
      <div
        data-lenis-prevent
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="ff-modal-panel relative z-10 w-full max-w-[540px] max-h-[92dvh] rounded-t-[32px] sm:rounded-[32px] bg-[#121212] border border-white/15 flex flex-col overflow-hidden shadow-2xl"
      >
        <div className="h-1 w-full bg-gradient-to-r from-[#FF8A1F] via-[#FF5A1F] to-[#E6FF3F]" />

        <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-2">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#1A1A1A] border border-white/10 px-3 py-1 text-[12px] font-medium text-[#E6FF3F]">
            <Sparkle weight="fill" size={14} />
            <span>{current.badge}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="min-h-[44px] min-w-[44px] -mr-2 rounded-full flex items-center justify-center text-[#A8A8A2] hover:text-[#F4F4F0] hover:bg-white/10 transition-colors"
          >
            <X weight="light" size={20} />
          </button>
        </div>

        <div ref={slideRef} className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 rounded-2xl bg-[#E6FF3F]/15 border border-[#E6FF3F]/30 text-[#E6FF3F] flex items-center justify-center shrink-0">
              <Icon weight="light" size={24} />
            </div>
            <div>
              <h2 className="font-display text-[22px] sm:text-[24px] font-bold text-[#F4F4F0] leading-tight">
                {current.title}
              </h2>
              <p className="mt-1.5 text-[15px] text-[#A8A8A2] leading-relaxed">{current.lead}</p>
            </div>
          </div>

          <div className="space-y-2.5">
            {current.bullets.map((line) => (
              <div
                key={line}
                className="flex items-start gap-3 rounded-2xl bg-[#1A1A1A] border border-white/[0.06] px-4 py-3"
              >
                <CheckCircle weight="fill" size={18} className="text-[#E6FF3F] shrink-0 mt-0.5" />
                <span className="text-[14px] sm:text-[15px] text-[#F4F4F0] leading-snug">{line}</span>
              </div>
            ))}
          </div>

          {isLast && isInstallable && !isInstalled ? (
            <Button
              variant="secondary"
              size="md"
              className="w-full"
              onClick={() => install()}
              icon={<DownloadSimple weight="light" size={18} />}
            >
              Install Fitness Freaks app
            </Button>
          ) : isLast && (platform === 'ios' || isIOS) && !isInstalled ? (
            <div className="flex items-center gap-3 rounded-2xl bg-[#1A1A1A] border border-[#E6FF3F]/25 px-4 py-3 text-[13px] text-[#A8A8A2]">
              <ShareNetwork size={18} weight="light" className="text-[#E6FF3F] shrink-0" />
              <span>In Safari, tap Share then Add to Home Screen for full-screen mobile view.</span>
            </div>
          ) : null}
        </div>

        {/* Step dots + Footer navigation */}
        <div className="px-6 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] border-t border-white/[0.08] bg-[#121212] space-y-4">
          <div className="flex items-center justify-center gap-2">
            {slides.map((s, idx) => (
              <button
                key={s.title}
                type="button"
                aria-label={`Guide step ${idx + 1}`}
                onClick={() => setStep(idx)}
                className={`h-2 rounded-full transition-all duration-300 ${
                  idx === step ? 'w-7 bg-[#E6FF3F]' : 'w-2 bg-white/20 hover:bg-white/35'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            {step > 0 ? (
              <Button variant="ghost" size="md" onClick={() => setStep((s) => s - 1)} icon={<ArrowLeft size={16} />}>
                Back
              </Button>
            ) : (
              <Button variant="ghost" size="md" onClick={onStartTour}>
                Live tour
              </Button>
            )}

            {!isLast ? (
              <Button
                variant="primary"
                size="md"
                onClick={() => setStep((s) => s + 1)}
                icon={<ArrowRight size={16} />}
              >
                Next
              </Button>
            ) : (
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="md" onClick={onStartTour}>
                  Live tour
                </Button>
                <Button variant="primary" size="md" onClick={onClose}>
                  Start using
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
