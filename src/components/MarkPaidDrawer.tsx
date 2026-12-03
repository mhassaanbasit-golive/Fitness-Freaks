import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, MagnifyingGlass, WhatsappLogo } from '@phosphor-icons/react';
import { apiFetch } from '../lib/api';
import {
  addMonthsClampedClient,
  formatPhoneLocal,
  formatRs,
  formatShortDate,
  whatsappDigits,
} from '../lib/format';
import { readUIPrefs, writeUIPrefs, type PaymentMethodPref } from '../lib/prefs';
import { gsap, shouldReduceMotion } from '../motion/gsap';
import { Avatar } from './ui/Avatar';
import { Button } from './ui/Button';
import { Input } from './ui/Controls';
import { DatePicker } from './ui/DatePicker';
import { Drawer } from './ui/Drawer';
import { StatusPill, type DerivedStatus } from './ui/StatusPill';
import { useToast } from './ui/Toast';

interface MarkPaidDrawerProps {
  open: boolean;
  initialMemberId?: string;
  todayStr: string;
  onClose: () => void;
  onSuccess?: () => void;
}

interface MemberItem {
  id: string;
  member_code: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  has_photo: boolean;
  anchor_day: number;
  monthly_fee: number;
  discount: number;
  derived: {
    derivedStatus: DerivedStatus;
    daysLate: number;
    isPartial: boolean;
    balance: number;
    nextDueDate: string | null;
    nextDueAmount: number;
  };
  cycles: Array<{
    id: string;
    due_date: string;
    amount_due: number;
    amount_paid: number;
    status: string;
  }>;
}

const METHODS: Array<{ value: PaymentMethodPref; label: string }> = [
  { value: 'cash', label: 'Cash' },
  { value: 'easypaisa', label: 'Easypaisa' },
  { value: 'jazzcash', label: 'JazzCash' },
  { value: 'bank', label: 'Bank' },
  { value: 'other', label: 'Other' },
];

export const MarkPaidDrawer: React.FC<MarkPaidDrawerProps> = ({
  open,
  initialMemberId,
  todayStr,
  onClose,
  onSuccess,
}) => {
  const qc = useQueryClient();
  const { showToast } = useToast();

  const [selectedMemberId, setSelectedMemberId] = useState<string | undefined>(initialMemberId);
  const [search, setSearch] = useState('');
  const [step, setStep] = useState<'pick' | 'details' | 'confirm' | 'done'>(
    initialMemberId ? 'details' : 'pick'
  );
  const [amountStr, setAmountStr] = useState('');
  const [method, setMethod] = useState<PaymentMethodPref>(() => readUIPrefs().lastPaymentMethod);
  const [paidOn, setPaidOn] = useState(todayStr);
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');
  const [doneResult, setDoneResult] = useState<{
    nextDueDate: string | null;
    remainingBalance: number;
    emailStatus: string;
    whatsappMessageId: string;
    whatsappBody?: string;
    memberPhone?: string | null;
  } | null>(null);

  const checkRef = useRef<SVGPathElement>(null);

  const { data: membersData } = useQuery({
    queryKey: ['members'],
    queryFn: () => apiFetch<{ members: MemberItem[] }>('/api/members'),
    enabled: open,
  });

  const members = membersData?.members ?? [];
  const member = useMemo(
    () => members.find((m) => m.id === selectedMemberId) ?? null,
    [members, selectedMemberId]
  );

  useEffect(() => {
    if (!open) return;
    setFormError('');
    setDoneResult(null);
    setSearch('');
    setNote('');
    setPaidOn(todayStr);
    setMethod(readUIPrefs().lastPaymentMethod);
    if (initialMemberId) {
      setSelectedMemberId(initialMemberId);
      setStep('details');
    } else {
      setSelectedMemberId(undefined);
      setStep('pick');
    }
  }, [open, initialMemberId, todayStr]);

  useEffect(() => {
    if (!member) return;
    const defaultAmt =
      member.derived.balance > 0
        ? member.derived.balance
        : member.derived.nextDueAmount > 0
          ? member.derived.nextDueAmount
          : Math.max(0, member.monthly_fee - member.discount);
    setAmountStr(String(defaultAmt));
  }, [member]);

  useEffect(() => {
    if (step !== 'done' || !checkRef.current || shouldReduceMotion()) return;
    const path = checkRef.current;
    const len = path.getTotalLength();
    gsap.fromTo(
      path,
      { strokeDasharray: len, strokeDashoffset: len },
      { strokeDashoffset: 0, duration: 0.6, ease: 'power3.out' }
    );
  }, [step]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return members
      .filter((m) => m.derived.derivedStatus !== 'inactive')
      .filter((m) => {
        if (!q) return true;
        if (m.full_name.toLowerCase().includes(q)) return true;
        if (m.member_code.toLowerCase().includes(q)) return true;
        if (digits && m.phone && m.phone.replace(/\D/g, '').includes(digits)) return true;
        return false;
      })
      .slice(0, 30);
  }, [members, search]);

  const openCycles = useMemo(() => {
    if (!member) return [];
    return member.cycles
      .filter((c) => c.status === 'open')
      .sort((a, b) => a.due_date.localeCompare(b.due_date));
  }, [member]);

  const totalDueNowAndNext = useMemo(() => {
    if (!member) return 0;
    if (member.derived.balance > 0) return member.derived.balance;
    return openCycles[0] ? Math.max(0, openCycles[0].amount_due - openCycles[0].amount_paid) : 0;
  }, [member, openCycles]);

  const numericAmount = Math.max(0, Number(amountStr.replace(/[^\d]/g, '')) || 0);

  const previewNextDue = useMemo(() => {
    if (!member || openCycles.length === 0) return null;
    let rem = numericAmount;
    for (const c of openCycles) {
      const need = Math.max(0, c.amount_due - c.amount_paid);
      if (rem >= need) {
        rem -= need;
      } else {
        return c.due_date;
      }
    }
    const last = openCycles[openCycles.length - 1];
    return addMonthsClampedClient(last.due_date, 1, member.anchor_day);
  }, [member, openCycles, numericAmount]);

  const payMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        nextDueDate: string | null;
        remainingBalance: number;
        isPartial: boolean;
        emailStatus: string;
        whatsappMessageId: string;
      }>('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          member_id: member!.id,
          amount: numericAmount,
          method,
          paid_on: paidOn,
          note: note.trim() || null,
        }),
      }),
    onSuccess: async (res) => {
      writeUIPrefs({ lastPaymentMethod: method });
      // Fetch the prepared WhatsApp message text so one tap opens WhatsApp
      let waBody = `Hi ${member!.full_name.split(' ')[0]}, we received your Rs ${numericAmount.toLocaleString('en-US')}. Thank you!`;
      try {
        const msgRes = await apiFetch<{ messages: Array<{ id: string; body: string }> }>(
          `/api/messages?member_id=${member!.id}&channel=whatsapp`
        );
        const match = msgRes.messages.find((m) => m.id === res.whatsappMessageId);
        if (match) waBody = match.body;
      } catch {
        // fallback text
      }

      setDoneResult({
        ...res,
        whatsappBody: waBody,
        memberPhone: member?.phone,
      });
      setStep('done');

      await Promise.all([
        qc.invalidateQueries({ queryKey: ['today'] }),
        qc.invalidateQueries({ queryKey: ['members'] }),
        qc.invalidateQueries({ queryKey: ['member', member!.id] }),
        qc.invalidateQueries({ queryKey: ['payments'] }),
        qc.invalidateQueries({ queryKey: ['messages'] }),
        qc.invalidateQueries({ queryKey: ['close'] }),
      ]);

      const emailToast =
        res.emailStatus === 'sent'
          ? 'Payment saved. Thank-you email sent.'
          : res.emailStatus === 'skipped'
            ? 'Payment saved. No email address.'
            : 'Payment saved. Thank-you email queued.';
      showToast({ message: emailToast, tone: 'success' });
      onSuccess?.();
    },
    onError: (err: Error) => {
      setFormError(err.message);
    },
  });

  const handleGoConfirm = () => {
    setFormError('');
    if (numericAmount <= 0) {
      setFormError('Enter an amount greater than zero.');
      return;
    }
    const msDiff = Date.parse(`${todayStr}T00:00:00Z`) - Date.parse(`${paidOn}T00:00:00Z`);
    if (msDiff / 86_400_000 > 31 && note.trim().length < 3) {
      setFormError('Payments more than 31 days back need a short note.');
      return;
    }
    setStep('confirm');
  };

  const handleSendWhatsApp = async () => {
    if (!doneResult || !doneResult.memberPhone) return;
    const digits = whatsappDigits(doneResult.memberPhone);
    const url = `https://wa.me/${digits}?text=${encodeURIComponent(doneResult.whatsappBody ?? '')}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    try {
      await apiFetch(`/api/messages/${doneResult.whatsappMessageId}/whatsapp-sent`, { method: 'POST' });
      qc.invalidateQueries({ queryKey: ['messages'] });
      qc.invalidateQueries({ queryKey: ['today'] });
    } catch {
      // ignore
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={step === 'pick' ? 'Who paid?' : step === 'done' ? 'Payment saved' : 'Mark paid'}
      subtitle={member && step !== 'pick' ? `${member.full_name} · ${member.member_code}` : undefined}
    >
      {step === 'pick' ? (
        <div className="space-y-4">
          <div className="relative">
            <MagnifyingGlass
              weight="light"
              size={18}
              className="absolute left-4 top-1/2 -translate-y-1/2 text-[#A8A8A2]"
            />
            <input
              autoFocus
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, code, or phone..."
              className="w-full min-h-[46px] rounded-full bg-[#1A1A1A] border border-white/10 pl-11 pr-4 text-[15px] text-[#F4F4F0] placeholder:text-[#6F6F6A] focus:border-[#E6FF3F] focus:outline-none"
            />
          </div>
          <div className="divide-y divide-white/[0.06]">
            {filteredMembers.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setSelectedMemberId(m.id);
                  setStep('details');
                }}
                className="w-full min-h-[60px] py-3 px-2 flex items-center justify-between gap-3 text-left hover:bg-white/[0.04] rounded-xl transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar memberId={m.id} memberCode={m.member_code} name={m.full_name} hasPhoto={m.has_photo} size={42} />
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-[#F4F4F0] truncate">{m.full_name}</p>
                    <p className="text-[13px] text-[#A8A8A2]">
                      {m.member_code} {m.phone ? `· ${formatPhoneLocal(m.phone)}` : ''}
                    </p>
                  </div>
                </div>
                <StatusPill status={m.derived.derivedStatus} daysLate={m.derived.daysLate} isPartial={m.derived.isPartial} />
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {step === 'details' && member ? (
        <div className="space-y-5">
          {!initialMemberId ? (
            <button
              type="button"
              onClick={() => setStep('pick')}
              className="inline-flex items-center gap-1.5 text-[14px] text-[#A8A8A2] hover:text-[#F4F4F0]"
            >
              <ArrowLeft size={16} weight="light" />
              Change member
            </button>
          ) : null}

          <div className="flex items-center gap-3.5 rounded-[20px] bg-[#1A1A1A] p-4 border border-white/[0.08]">
            <Avatar memberId={member.id} memberCode={member.member_code} name={member.full_name} hasPhoto={member.has_photo} size={48} />
            <div className="min-w-0 flex-1">
              <div className="font-medium text-[#F4F4F0] truncate">{member.full_name}</div>
              <div className="mt-1">
                <StatusPill
                  status={member.derived.derivedStatus}
                  daysLate={member.derived.daysLate}
                  isPartial={member.derived.isPartial}
                />
              </div>
            </div>
          </div>

          <div>
            <p className="text-[14px] text-[#A8A8A2] mb-2">Open cycles</p>
            <div className="space-y-2">
              {openCycles.slice(0, 4).map((c) => {
                const rem = Math.max(0, c.amount_due - c.amount_paid);
                return (
                  <div
                    key={c.id}
                    className="flex items-center justify-between rounded-xl bg-[#1A1A1A] px-4 py-2.5 text-[14px]"
                  >
                    <span className="text-[#F4F4F0]">{formatShortDate(c.due_date)} fee</span>
                    <span className="font-num font-medium text-[#F4F4F0]">{formatRs(rem)}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <Input
              id="pay-amount"
              label="Amount (Rs)"
              inputMode="numeric"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value.replace(/[^\d]/g, ''))}
              className="font-num text-[22px] font-semibold"
            />
            {numericAmount > 0 && totalDueNowAndNext > 0 && numericAmount < totalDueNowAndNext ? (
              <p className="mt-1.5 text-[13px] text-[#FF8A1F]">
                Partial: {formatRs(totalDueNowAndNext - numericAmount)} will remain open.
              </p>
            ) : null}
            {numericAmount > totalDueNowAndNext && totalDueNowAndNext > 0 ? (
              <p className="mt-1.5 text-[13px] text-[#E6FF3F]">
                Includes {formatRs(numericAmount - totalDueNowAndNext)} advance toward next cycle.
              </p>
            ) : null}
          </div>

          <div>
            <p className="text-[14px] text-[#A8A8A2] mb-2">Payment method</p>
            <div className="grid grid-cols-3 gap-2">
              {METHODS.map((m) => {
                const active = method === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setMethod(m.value)}
                    className={`min-h-[46px] rounded-2xl px-3 text-[14px] font-medium transition-colors border ${
                      active
                        ? 'bg-[#E6FF3F] text-[#0E0E0E] border-[#E6FF3F]'
                        : 'bg-[#1A1A1A] text-[#F4F4F0] border-white/10 hover:bg-[#242424]'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          <DatePicker id="pay-date" label="Payment date" value={paidOn} onChange={setPaidOn} />

          <Input
            id="pay-note"
            label="Note (optional)"
            placeholder="Receipt or comment"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />

          {formError ? <p className="text-[14px] text-[#FF3B1F]">{formError}</p> : null}

          <div className="pt-2 flex items-center justify-end gap-3">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" size="lg" magnetic onClick={handleGoConfirm}>
              Review payment
            </Button>
          </div>
        </div>
      ) : null}

      {step === 'confirm' && member ? (
        <div className="space-y-6">
          <div className="rounded-[24px] bg-[#1A1A1A] border border-white/10 p-5 space-y-3">
            <p className="text-[17px] leading-relaxed text-[#F4F4F0]">
              <strong className="font-semibold">{member.full_name}</strong> paid{' '}
              <strong className="font-num font-semibold text-[#E6FF3F]">{formatRs(numericAmount)}</strong> by{' '}
              <span className="capitalize">{method}</span> on {formatShortDate(paidOn)}.
              {previewNextDue ? ` Next fee due ${formatShortDate(previewNextDue)}.` : ''}
            </p>
            <div className="border-t border-white/[0.08] pt-3">
              <p className="text-[13px] text-[#A8A8A2] mb-1">Thank-you message preview</p>
              <p className="text-[14px] text-[#F4F4F0]/90">
                Hi {member.full_name.split(' ')[0]}, we received your {formatRs(numericAmount)}. Thank you!{' '}
                {previewNextDue ? `Your next fee is due on ${formatShortDate(previewNextDue)}.` : ''}{' '}
                Now go lift something heavy.
              </p>
            </div>
          </div>

          {formError ? <p className="text-[14px] text-[#FF3B1F]">{formError}</p> : null}

          <div className="flex flex-col sm:flex-row gap-3">
            <Button
              variant="primary"
              size="lg"
              magnetic
              loading={payMutation.isPending}
              onClick={() => payMutation.mutate()}
              className="flex-1"
            >
              Confirm payment
            </Button>
            <Button variant="ghost" size="lg" onClick={() => setStep('details')}>
              Back
            </Button>
          </div>
        </div>
      ) : null}

      {step === 'done' && doneResult ? (
        <div className="py-6 text-center space-y-6">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[#E6FF3F]/15 border border-[#E6FF3F]/40">
            <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
              <path
                ref={checkRef}
                d="M10 21L17 28L30 13"
                stroke="#E6FF3F"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div>
            <h3 className="font-display text-[24px] font-bold text-[#F4F4F0]">
              {formatRs(numericAmount)} saved
            </h3>
            <p className="mt-2 text-[15px] text-[#A8A8A2]">
              {doneResult.emailStatus === 'sent'
                ? 'Thank-you email sent.'
                : doneResult.emailStatus === 'skipped'
                  ? 'Member has no email address.'
                  : 'Thank-you email is queued.'}
            </p>
            {doneResult.remainingBalance > 0 ? (
              <p className="mt-1 text-[14px] text-[#FF8A1F]">
                Remaining balance: {formatRs(doneResult.remainingBalance)}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-3">
            {doneResult.memberPhone ? (
              <Button
                variant="primary"
                size="lg"
                onClick={handleSendWhatsApp}
                icon={<WhatsappLogo weight="light" size={20} />}
              >
                Send on WhatsApp
              </Button>
            ) : null}
            <Button variant="secondary" size="lg" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      ) : null}
    </Drawer>
  );
};
