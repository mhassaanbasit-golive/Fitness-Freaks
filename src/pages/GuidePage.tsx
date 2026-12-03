import React from 'react';
import { DeviceMobile, DownloadSimple, ShareNetwork } from '@phosphor-icons/react';
import { usePWAInstall } from '../lib/pwa';
import { usePortal } from '../components/PortalContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

const SECTIONS = [
  {
    title: 'Your morning routine (2 minutes)',
    text: 'Open Today. Look at Overdue and Do these now. Open Messages to send any ready WhatsApp reminders with one tap. Automatic emails go out by themselves at 9:00 AM.',
    icon: (
      <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
        <circle cx="22" cy="22" r="14" stroke="#E6FF3F" strokeWidth="2" />
        <path d="M22 14V22L28 25" stroke="#FF5A1F" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    title: 'When a member pays',
    text: 'Tap Mark paid from anywhere, pick the member, check the amount and method (Cash, Easypaisa, JazzCash, Bank), and confirm. A thank-you email is sent automatically and a WhatsApp reply is ready for one tap.',
    icon: (
      <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
        <rect x="8" y="10" width="28" height="24" rx="7" stroke="#E6FF3F" strokeWidth="2" />
        <path d="M16 22L20 26L29 17" stroke="#FF5A1F" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    title: 'How WhatsApp messages work',
    text: 'There is no paid WhatsApp API. Every message is written for you in Messages. Tap Send on WhatsApp to open the chat with the text already typed, then press Send in WhatsApp.',
    icon: (
      <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
        <path d="M10 22C10 15.4 15.4 10 22 10C28.6 10 34 15.4 34 22C34 28.6 28.6 34 22 34H11L13.5 29C11.3 27 10 24.6 10 22Z" stroke="#E6FF3F" strokeWidth="2" />
      </svg>
    ),
  },
  {
    title: 'How automatic emails work',
    text: 'Emails send from fitnessfreakspak@gmail.com: a gentle reminder 2 days before due date, an instant thank-you when marked paid, and daily reminders starting 2 days after due date until settled.',
    icon: (
      <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
        <rect x="7" y="12" width="30" height="20" rx="5" stroke="#FF5A1F" strokeWidth="2" />
        <path d="M9 14L22 24L35 14" stroke="#E6FF3F" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    title: 'Your night routine (Daily Close)',
    text: 'Before leaving, open Daily Close. Mark every due or overdue member as Paid, Unpaid, or Will pay on a promised date. Close the day so Mohsin sees a clean nightly record.',
    icon: (
      <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
        <path d="M27 11C21 12 17 17.5 18 23.5C19 29 24.5 33 31 32C26.5 34.5 20.5 34 16.5 30C12.5 26 12 19.5 15.5 15C18.5 11.5 23 10 27 11Z" stroke="#E6FF3F" strokeWidth="2" />
      </svg>
    ),
  },
  {
    title: 'Freezing, discounts, and partial payments',
    text: 'Partial payments keep the cycle open for the rest. Advance payments apply up to one upcoming cycle. Freezing pauses reminders and shifts the next unpaid due date forward when you unfreeze.',
    icon: (
      <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
        <line x1="22" y1="8" x2="22" y2="36" stroke="#E6FF3F" strokeWidth="2" strokeLinecap="round" />
        <line x1="10" y1="15" x2="34" y2="29" stroke="#FF5A1F" strokeWidth="2" strokeLinecap="round" />
        <line x1="34" y1="15" x2="10" y2="29" stroke="#FF5A1F" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    title: 'Weekly report & if you made a mistake',
    text: 'Every Sunday at 9 PM PK, the weekly summary goes to the owner by email with CSV files attached. Never delete a payment: open the member or Payments and click Void with a short reason.',
    icon: (
      <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
        <rect x="9" y="24" width="6" height="10" rx="2" stroke="#FF5A1F" strokeWidth="2" />
        <rect x="19" y="17" width="6" height="17" rx="2" stroke="#E6FF3F" strokeWidth="2" />
        <rect x="29" y="10" width="6" height="24" rx="2" stroke="#E6FF3F" strokeWidth="2" />
      </svg>
    ),
  },
];

export const GuidePage: React.FC = () => {
  const { startTour, openDeviceGuide } = usePortal();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  return (
    <div className="space-y-6 max-w-[960px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] sm:text-[36px] font-bold">How it works</h1>
          <p className="mt-1 text-[14px] text-[#A8A8A2]">Plain guide for running Fitness Freaks day to day</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          <Button variant="secondary" size="md" className="flex-1 sm:flex-none" onClick={openDeviceGuide}>
            New-device guide
          </Button>
          <Button variant="primary" size="md" className="flex-1 sm:flex-none" onClick={startTour}>
            Replay the tour
          </Button>
        </div>
      </div>

      {/* New device quick install card */}
      <Card variant="raised" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="h-12 w-12 rounded-2xl bg-[#E6FF3F]/15 border border-[#E6FF3F]/30 text-[#E6FF3F] flex items-center justify-center shrink-0">
              <DeviceMobile weight="light" size={24} />
            </div>
            <div>
              <h2 className="font-display text-[18px] font-bold text-[#F4F4F0]">
                Using this on a new phone or PC
              </h2>
              <p className="mt-1 text-[14px] text-[#A8A8A2] leading-relaxed">
                Install Fitness Freaks on your Home Screen so it launches full-screen without browser bars and stays ready at reception.
              </p>
            </div>
          </div>

          {!isInstalled && isInstallable ? (
            <Button
              variant="primary"
              size="md"
              onClick={install}
              icon={<DownloadSimple weight="light" size={18} />}
            >
              Install app on this device
            </Button>
          ) : null}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[14px]">
          <div className="rounded-2xl bg-[#121212] border border-white/[0.06] p-4 space-y-1.5">
            <div className="flex items-center gap-2 font-medium text-[#F4F4F0]">
              <ShareNetwork size={16} weight="light" className="text-[#E6FF3F]" />
              <span>iPhone / iPad (Safari)</span>
            </div>
            <p className="text-[#A8A8A2] leading-relaxed">
              Tap the Share icon in Safari, scroll down, and tap <strong className="text-[#F4F4F0]">Add to Home Screen</strong>.
            </p>
          </div>
          <div className="rounded-2xl bg-[#121212] border border-white/[0.06] p-4 space-y-1.5">
            <div className="flex items-center gap-2 font-medium text-[#F4F4F0]">
              <DownloadSimple size={16} weight="light" className="text-[#E6FF3F]" />
              <span>Android / Desktop Chrome</span>
            </div>
            <p className="text-[#A8A8A2] leading-relaxed">
              {isInstalled
                ? 'Already installed in app mode on this device.'
                : isIOS
                  ? 'On Android Chrome, open the 3-dot menu and tap Install app.'
                  : 'Tap Install app in the top bar or open browser menu → Install Fitness Freaks.'}
            </p>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        {SECTIONS.map((sec) => (
          <Card key={sec.title} variant="dark" className="space-y-3">
            <div className="flex items-center gap-4">
              <div className="h-12 w-12 rounded-2xl bg-[#1A1A1A] flex items-center justify-center shrink-0">
                {sec.icon}
              </div>
              <h2 className="font-display text-[17px] sm:text-[18px] font-bold text-[#F4F4F0]">{sec.title}</h2>
            </div>
            <p className="text-[14px] sm:text-[15px] text-[#A8A8A2] leading-relaxed">{sec.text}</p>
          </Card>
        ))}
      </div>
    </div>
  );
};
