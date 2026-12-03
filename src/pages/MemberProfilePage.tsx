import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Camera,
  Copy,
  DotsThree,
  EnvelopeSimple,
  Eye,
  PaperPlaneTilt,
  Trash,
  WhatsappLogo,
} from '@phosphor-icons/react';
import { apiFetch } from '../lib/api';
import {
  addDaysClient,
  formatHuman,
  formatPhoneLocal,
  formatPKDateTime,
  formatRs,
  formatShortDate,
  resizeAndCompressPhoto,
  whatsappDigits,
} from '../lib/format';
import { EmailPreviewDialog, type EmailPreviewPayload } from '../components/EmailPreviewDialog';
import { usePortal } from '../components/PortalContext';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input, Switch, Tabs, Textarea } from '../components/ui/Controls';
import { DatePicker } from '../components/ui/DatePicker';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/Feedback';
import { StatusPill, type DerivedStatus } from '../components/ui/StatusPill';
import { useToast } from '../components/ui/Toast';
import { MemberAttendanceTab } from '../features/attendance/MemberAttendanceTab';

interface MemberDetailResponse {
  member: {
    id: string;
    member_code: string;
    full_name: string;
    phone: string | null;
    email: string | null;
    has_photo: boolean;
    join_date: string;
    status: 'active' | 'frozen' | 'inactive';
    frozen_from: string | null;
    inactive_since: string | null;
    monthly_fee: number;
    discount: number;
    notes: string | null;
    promise_until: string | null;
    promise_note: string | null;
    messages_enabled: number;
    device_user_id: string | null;
  };
  derived: {
    derivedStatus: DerivedStatus;
    daysLate: number;
    isPartial: boolean;
    balance: number;
    nextDueDate: string | null;
    nextDueAmount: number;
  };
  paidThisYear: number;
  sentMessages: number;
  cycles: Array<{
    id: string;
    due_date: string;
    amount_due: number;
    amount_paid: number;
    status: string;
    paid_on: string | null;
  }>;
  payments: Array<{
    id: string;
    amount: number;
    method: string;
    paid_on: string;
    note: string | null;
    recorded_by: string;
    is_historical: number;
    voided: number;
    void_reason: string | null;
  }>;
  messages: Array<{
    id: string;
    type: string;
    channel: string;
    planned_for: string;
    status: string;
    subject: string | null;
    body: string;
    html?: string | null;
    to_address?: string | null;
    error: string | null;
    scheduled_at?: string | null;
    sent_at: string | null;
  }>;
}

export const MemberProfilePage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const { todayStr, featureAttendance, openMarkPaid, openMemberForm } = usePortal();

  const [tab, setTab] = useState<'overview' | 'fees' | 'messages' | 'notes' | 'attendance'>('overview');
  const [menuOpen, setMenuOpen] = useState(false);

  const [freezeOpen, setFreezeOpen] = useState(false);
  const [freezeDate, setFreezeDate] = useState(todayStr);

  const [reactivateOpen, setReactivateOpen] = useState(false);
  const [reactivateDue, setReactivateDue] = useState(todayStr);

  const [promiseOpen, setPromiseOpen] = useState(false);
  const [promiseDate, setPromiseDate] = useState(() => addDaysClient(todayStr, 2));
  const [promiseNote, setPromiseNote] = useState('');

  const [writeoffOpen, setWriteoffOpen] = useState(false);
  const [writeoffReason, setWriteoffReason] = useState('');

  const [voidTargetId, setVoidTargetId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const [removeOpen, setRemoveOpen] = useState(false);

  const [manualChannel, setManualChannel] = useState<'whatsapp' | 'email'>('whatsapp');
  const [manualSubject, setManualSubject] = useState('Message from Fitness Freaks');
  const [manualText, setManualText] = useState('');
  const [delayMinutes, setDelayMinutes] = useState<0 | 5>(0);

  const [notesDraft, setNotesDraft] = useState('');
  const [notesSaving, setNotesSaving] = useState(false);
  const [emailPreview, setEmailPreview] = useState<EmailPreviewPayload | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['member', id],
    queryFn: () => apiFetch<MemberDetailResponse>(`/api/members/${id}`),
    enabled: Boolean(id),
    refetchInterval: (query) =>
      query.state.data?.messages.some((m) => m.status === 'queued' && Boolean(m.scheduled_at)) ? 15_000 : false,
  });

  useEffect(() => {
    if (data?.member) {
      setNotesDraft(data.member.notes ?? '');
      setPromiseDate(data.member.promise_until ?? addDaysClient(todayStr, 2));
      setPromiseNote(data.member.promise_note ?? '');
    }
  }, [data?.member, todayStr]);

  const invalidateAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['member', id] }),
      qc.invalidateQueries({ queryKey: ['members'] }),
      qc.invalidateQueries({ queryKey: ['today'] }),
      qc.invalidateQueries({ queryKey: ['payments'] }),
      qc.invalidateQueries({ queryKey: ['messages'] }),
      qc.invalidateQueries({ queryKey: ['close'] }),
    ]);
  };

  const photoMutation = useMutation({
    mutationFn: (photo_data: string | null) =>
      apiFetch(`/api/members/${id}/photo`, {
        method: 'POST',
        body: JSON.stringify({ photo_data }),
      }),
    onSuccess: async () => {
      await invalidateAll();
      showToast({ message: 'Photo updated.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await resizeAndCompressPhoto(file);
      photoMutation.mutate(compressed);
    } catch (err) {
      showToast({ message: (err as Error).message, tone: 'danger' });
    }
  };

  const toggleMessagesMutation = useMutation({
    mutationFn: (enabled: boolean) =>
      apiFetch(`/api/members/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ messages_enabled: enabled ? 1 : 0 }),
      }),
    onSuccess: invalidateAll,
  });

  const saveNotes = async () => {
    if (!data?.member || notesDraft === (data.member.notes ?? '')) return;
    setNotesSaving(true);
    try {
      await apiFetch(`/api/members/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ notes: notesDraft.trim() || null }),
      });
      await invalidateAll();
      showToast({ message: 'Notes saved.', tone: 'success' });
    } catch (err) {
      showToast({ message: (err as Error).message, tone: 'danger' });
    } finally {
      setNotesSaving(false);
    }
  };

  const freezeMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/members/${id}/freeze`, { method: 'POST', body: JSON.stringify({ start_date: freezeDate }) }),
    onSuccess: async () => {
      setFreezeOpen(false);
      await invalidateAll();
      showToast({ message: 'Membership frozen.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const unfreezeMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ frozenDays: number; newNextDueDate: string | null }>(`/api/members/${id}/unfreeze`, {
        method: 'POST',
        body: JSON.stringify({ unfreeze_date: todayStr }),
      }),
    onSuccess: async (res) => {
      await invalidateAll();
      showToast({
        message: `Membership unfrozen (${res.frozenDays} days).${res.newNextDueDate ? ` Next due ${formatShortDate(res.newNextDueDate)}.` : ''}`,
        tone: 'success',
      });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const inactiveMutation = useMutation({
    mutationFn: () => apiFetch(`/api/members/${id}/inactive`, { method: 'POST' }),
    onSuccess: async () => {
      await invalidateAll();
      showToast({ message: 'Member marked inactive.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const reactivateMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/members/${id}/reactivate`, {
        method: 'POST',
        body: JSON.stringify({ next_due_date: reactivateDue }),
      }),
    onSuccess: async () => {
      setReactivateOpen(false);
      await invalidateAll();
      showToast({ message: 'Member reactivated.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const promiseMutation = useMutation({
    mutationFn: (clear: boolean) =>
      apiFetch(`/api/members/${id}/promise`, {
        method: 'POST',
        body: JSON.stringify({
          promise_until: clear ? null : promiseDate,
          promise_note: clear ? null : promiseNote.trim() || null,
        }),
      }),
    onSuccess: async () => {
      setPromiseOpen(false);
      await invalidateAll();
      showToast({ message: 'Promise date updated.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const writeoffMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/members/${id}/writeoff`, {
        method: 'POST',
        body: JSON.stringify({ reason: writeoffReason }),
      }),
    onSuccess: async () => {
      setWriteoffOpen(false);
      setWriteoffReason('');
      await invalidateAll();
      showToast({ message: 'Unpaid fees written off.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const voidMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/payments/${voidTargetId}/void`, {
        method: 'POST',
        body: JSON.stringify({ reason: voidReason }),
      }),
    onSuccess: async () => {
      setVoidTargetId(null);
      setVoidReason('');
      await invalidateAll();
      showToast({ message: 'Payment voided and cycle updated.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const removeMutation = useMutation({
    mutationFn: () => apiFetch(`/api/members/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['members'] });
      await qc.invalidateQueries({ queryKey: ['today'] });
      showToast({ message: 'Member removed.', tone: 'success' });
      navigate('/members');
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const manualMsgMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ id: string; status: string; scheduledAt?: string; error?: string }>('/api/messages/manual', {
        method: 'POST',
        body: JSON.stringify({
          member_id: id,
          channel: manualChannel,
          subject: manualChannel === 'email' ? manualSubject : undefined,
          text: manualText,
          delay_minutes: manualChannel === 'email' && delayMinutes > 0 ? delayMinutes : undefined,
        }),
      }),
    onSuccess: async (res) => {
      if (manualChannel === 'whatsapp' && data?.member.phone) {
        const digits = whatsappDigits(data.member.phone);
        window.open(`https://wa.me/${digits}?text=${encodeURIComponent(manualText)}`, '_blank', 'noopener,noreferrer');
      }
      const scheduledDelay = delayMinutes;
      setManualText('');
      setDelayMinutes(0);
      await invalidateAll();
      if (manualChannel === 'whatsapp') {
        showToast({ message: 'Opened WhatsApp and saved message.', tone: 'success' });
      } else if (res.status === 'failed') {
        showToast({ message: res.error || 'Email could not be sent.', tone: 'danger' });
      } else if (res.status === 'queued' && scheduledDelay > 0) {
        showToast({ message: `Email scheduled for ${scheduledDelay} minutes from now.`, tone: 'success' });
      } else {
        showToast({ message: res.status === 'sent' ? 'Email sent.' : 'Email queued.', tone: 'success' });
      }
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-36 w-full rounded-[28px]" />
        <Skeleton className="h-96 w-full rounded-[28px]" />
      </div>
    );
  }

  if (error || !data) {
    return <ErrorState message={(error as Error)?.message ?? 'Member not found.'} onRetry={() => refetch()} />;
  }

  const { member, derived, cycles, payments, messages } = data;
  const netFee = Math.max(0, member.monthly_fee - member.discount);

  return (
    <div className="space-y-6">
      <Link to="/members" className="inline-flex items-center gap-2 text-[14px] text-[#A8A8A2] hover:text-[#F4F4F0]">
        <ArrowLeft weight="light" size={16} />
        All members
      </Link>

      {/* Profile header card */}
      <Card variant="dark">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="flex flex-wrap items-center gap-5">
            <div className="relative group">
              <Avatar
                memberId={member.id}
                memberCode={member.member_code}
                name={member.full_name}
                hasPhoto={member.has_photo}
                size={96}
                rounded="square"
              />
              <label
                aria-label="Change member photo"
                className="absolute -bottom-2 -right-2 h-9 w-9 rounded-full bg-[#1A1A1A] border border-white/15 flex items-center justify-center text-[#F4F4F0] hover:bg-[#E6FF3F] hover:text-[#0E0E0E] cursor-pointer transition-colors"
              >
                <Camera weight="light" size={17} />
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="font-display text-[26px] sm:text-[32px] font-bold text-[#F4F4F0]">
                  {member.full_name}
                </h1>
                <StatusPill status={derived.derivedStatus} daysLate={derived.daysLate} isPartial={derived.isPartial} />
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[14px] text-[#A8A8A2]">
                <span className="font-num">{member.member_code}</span>
                {member.phone ? (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(formatPhoneLocal(member.phone));
                      showToast({ message: 'Phone copied.' });
                    }}
                    className="inline-flex items-center gap-1.5 hover:text-[#F4F4F0]"
                  >
                    <span className="font-num">{formatPhoneLocal(member.phone)}</span>
                    <Copy weight="light" size={14} />
                  </button>
                ) : null}
                {member.email ? (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(member.email!);
                      showToast({ message: 'Email copied.' });
                    }}
                    className="inline-flex items-center gap-1.5 hover:text-[#F4F4F0]"
                  >
                    <span>{member.email}</span>
                    <Copy weight="light" size={14} />
                  </button>
                ) : null}
              </div>

              <p className="text-[13px] text-[#6F6F6A]">
                Joined {formatHuman(member.join_date)} · Monthly fee {formatRs(netFee)}
                {member.discount > 0 ? ` (${formatRs(member.monthly_fee)} − ${formatRs(member.discount)} discount)` : ''}
              </p>
              {member.promise_until ? (
                <p className="text-[13px] text-[#E6FF3F]">
                  Promised to pay on {formatHuman(member.promise_until)}
                  {member.promise_note ? ` — ${member.promise_note}` : ''}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full lg:w-auto">
            <Button variant="primary" size="md" magnetic className="flex-1 sm:flex-none" onClick={() => openMarkPaid(member.id)}>
              Mark paid
            </Button>
            {member.phone ? (
              <a
                href={`https://wa.me/${whatsappDigits(member.phone)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 sm:flex-none"
              >
                <Button variant="secondary" size="md" className="w-full sm:w-auto" icon={<WhatsappLogo weight="light" size={18} />}>
                  WhatsApp
                </Button>
              </a>
            ) : null}
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setTab('messages');
                setManualChannel('email');
              }}
              icon={<EnvelopeSimple weight="light" size={18} />}
            >
              Email
            </Button>

            <div className="relative">
              <Button
                variant="secondary"
                size="md"
                aria-label="More actions"
                onClick={() => setMenuOpen((o) => !o)}
                icon={<DotsThree weight="bold" size={20} />}
              />
              {menuOpen ? (
                <div className="absolute right-0 top-full mt-2 w-[230px] rounded-[22px] bg-[#161615] border border-white/15 p-2 shadow-2xl z-30 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      openMemberForm(member.id);
                    }}
                    className="w-full text-left rounded-xl px-3.5 py-2.5 text-[14px] text-[#F4F4F0] hover:bg-white/5"
                  >
                    Edit details
                  </button>
                  {member.has_photo ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        photoMutation.mutate(null);
                      }}
                      className="w-full text-left rounded-xl px-3.5 py-2.5 text-[14px] text-[#F4F4F0] hover:bg-white/5"
                    >
                      Remove photo
                    </button>
                  ) : null}
                  {member.status === 'active' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setFreezeOpen(true);
                      }}
                      className="w-full text-left rounded-xl px-3.5 py-2.5 text-[14px] text-[#F4F4F0] hover:bg-white/5"
                    >
                      Freeze membership
                    </button>
                  ) : null}
                  {member.status === 'frozen' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        unfreezeMutation.mutate();
                      }}
                      className="w-full text-left rounded-xl px-3.5 py-2.5 text-[14px] text-[#E6FF3F] hover:bg-white/5"
                    >
                      Unfreeze membership
                    </button>
                  ) : null}
                  {member.status !== 'inactive' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        inactiveMutation.mutate();
                      }}
                      className="w-full text-left rounded-xl px-3.5 py-2.5 text-[14px] text-[#F4F4F0] hover:bg-white/5"
                    >
                      Make inactive
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setReactivateOpen(true);
                      }}
                      className="w-full text-left rounded-xl px-3.5 py-2.5 text-[14px] text-[#E6FF3F] hover:bg-white/5"
                    >
                      Reactivate member
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setPromiseOpen(true);
                    }}
                    className="w-full text-left rounded-xl px-3.5 py-2.5 text-[14px] text-[#F4F4F0] hover:bg-white/5"
                  >
                    Set promise-to-pay date
                  </button>
                  {derived.balance > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setWriteoffOpen(true);
                      }}
                      className="w-full text-left rounded-xl px-3.5 py-2.5 text-[14px] text-[#FF8A1F] hover:bg-white/5"
                    >
                      Write off unpaid fees
                    </button>
                  ) : null}
                  {payments.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setRemoveOpen(true);
                      }}
                      className="w-full flex items-center gap-2 text-left rounded-xl px-3.5 py-2.5 text-[14px] text-[#FF3B1F] hover:bg-white/5"
                    >
                      <Trash size={16} weight="light" />
                      Remove member
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </Card>

      {/* Tabs */}
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'overview', label: 'Overview' },
          { value: 'fees', label: 'Fees & payments', count: cycles.length },
          { value: 'messages', label: 'Messages', count: messages.length },
          { value: 'notes', label: 'Notes' },
          ...(featureAttendance ? [{ value: 'attendance' as const, label: 'Attendance' }] : []),
        ]}
      />

      {/* Overview Tab */}
      {tab === 'overview' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card variant="dark">
              <p className="text-[13px] text-[#A8A8A2]">Balance owed</p>
              <p className="mt-2 font-num text-[30px] font-semibold text-[#F4F4F0]">{formatRs(derived.balance)}</p>
            </Card>
            <Card variant="dark">
              <p className="text-[13px] text-[#A8A8A2]">Next due date</p>
              <p className="mt-2 font-num text-[24px] font-semibold text-[#F4F4F0]">
                {derived.nextDueDate ? formatHuman(derived.nextDueDate) : '—'}
              </p>
            </Card>
            <Card variant="dark">
              <p className="text-[13px] text-[#A8A8A2]">Paid this year</p>
              <p className="mt-2 font-num text-[30px] font-semibold text-[#E6FF3F]">{formatRs(data.paidThisYear)}</p>
            </Card>
            <Card variant="dark">
              <p className="text-[13px] text-[#A8A8A2]">Messages sent</p>
              <p className="mt-2 font-num text-[30px] font-semibold text-[#F4F4F0]">{data.sentMessages}</p>
            </Card>
          </div>

          <Card variant="dark">
            <h2 className="font-display text-[20px] font-bold mb-4">Recent fee timeline</h2>
            {cycles.length === 0 ? (
              <EmptyState title="No fee cycles yet." />
            ) : (
              <div className="space-y-3">
                {cycles.slice(0, 8).map((c) => {
                  const isVoid = c.status === 'void';
                  const isPaid = c.status === 'paid';
                  const rem = Math.max(0, c.amount_due - c.amount_paid);
                  return (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#1A1A1A] px-4 py-3"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`h-2.5 w-2.5 rounded-full ${
                            isVoid ? 'bg-[#6F6F6A]' : isPaid ? 'bg-[#E6FF3F]' : 'bg-[#FF5A1F]'
                          }`}
                        />
                        <div>
                          <p className="text-[15px] font-medium text-[#F4F4F0]">{formatHuman(c.due_date)}</p>
                          <p className="text-[13px] text-[#A8A8A2]">
                            {isVoid
                              ? 'Written off'
                              : isPaid
                                ? `Paid on ${formatHuman(c.paid_on)}`
                                : c.amount_paid > 0
                                  ? `${formatRs(c.amount_paid)} paid · ${formatRs(rem)} remaining`
                                  : `Unpaid · ${formatRs(c.amount_due)}`}
                          </p>
                        </div>
                      </div>
                      <span className="font-num text-[15px] font-semibold text-[#F4F4F0]">
                        {formatRs(c.amount_due)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* Fees & Payments Tab */}
      {tab === 'fees' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Card variant="dark" className="lg:col-span-6">
            <h2 className="font-display text-[20px] font-bold mb-4">Fee cycles</h2>
            <div className="divide-y divide-white/[0.06]">
              {cycles.map((c) => (
                <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[15px] font-medium text-[#F4F4F0]">{formatHuman(c.due_date)}</p>
                    <p className="text-[13px] text-[#A8A8A2]">
                      Paid {formatRs(c.amount_paid)} of {formatRs(c.amount_due)}
                    </p>
                  </div>
                  <span className="text-[13px] font-medium capitalize text-[#E6FF3F]">
                    {c.status}
                  </span>
                </div>
              ))}
            </div>
          </Card>

          <Card variant="dark" className="lg:col-span-6">
            <h2 className="font-display text-[20px] font-bold mb-4">Payments</h2>
            {payments.length === 0 ? (
              <EmptyState title="No payments recorded yet." />
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {payments.map((p) => (
                  <div key={p.id} className="py-3.5 flex items-start justify-between gap-3">
                    <div>
                      <p className={`font-num text-[16px] font-semibold ${p.voided ? 'line-through text-[#6F6F6A]' : 'text-[#F4F4F0]'}`}>
                        {formatRs(p.amount)}{' '}
                        <span className="text-[13px] font-normal text-[#A8A8A2] capitalize">· {p.method}</span>
                      </p>
                      <p className="text-[13px] text-[#A8A8A2]">
                        {formatHuman(p.paid_on)} · by {p.recorded_by}
                        {p.is_historical ? ' · Imported history' : ''}
                      </p>
                      {p.note ? <p className="text-[13px] text-[#6F6F6A] mt-0.5">{p.note}</p> : null}
                      {p.voided ? (
                        <p className="text-[13px] text-[#FF5A1F] mt-0.5">Voided: {p.void_reason}</p>
                      ) : null}
                    </div>
                    {!p.voided ? (
                      <Button variant="ghost" size="sm" onClick={() => setVoidTargetId(p.id)}>
                        Void
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* Messages Tab */}
      {tab === 'messages' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Card variant="dark" className="lg:col-span-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[20px] font-bold">Send a message</h2>
            </div>
            <Switch
              id="member-msg-toggle"
              label="Automatic fee messages"
              description="Turn off to pause automated emails and WhatsApp queue for this member."
              checked={member.messages_enabled === 1}
              onChange={(val) => toggleMessagesMutation.mutate(val)}
            />

            <div className="flex gap-2 pt-2">
              {(['whatsapp', 'email'] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setManualChannel(ch)}
                  className={`flex-1 min-h-[42px] rounded-full text-[14px] font-medium capitalize border transition-colors ${
                    manualChannel === ch
                      ? 'bg-[#E6FF3F] text-[#0E0E0E] border-[#E6FF3F]'
                      : 'bg-[#1A1A1A] text-[#A8A8A2] border-white/10'
                  }`}
                >
                  {ch}
                </button>
              ))}
            </div>

            {manualChannel === 'email' ? (
              <div className="space-y-3">
                <Input
                  id="manual-subj"
                  label="Subject"
                  value={manualSubject}
                  onChange={(e) => setManualSubject(e.target.value)}
                />
                <div>
                  <p className="text-[13px] font-medium text-[#A8A8A2] mb-1.5">Send timing</p>
                  <div className="flex gap-2">
                    {[
                      { value: 0 as const, label: 'Send now' },
                      { value: 5 as const, label: 'In 5 minutes' },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setDelayMinutes(opt.value)}
                        className={`flex-1 min-h-[38px] rounded-full text-[13px] font-medium border transition-colors ${
                          delayMinutes === opt.value
                            ? 'bg-[#E6FF3F] text-[#0E0E0E] border-[#E6FF3F]'
                            : 'bg-[#1A1A1A] text-[#A8A8A2] border-white/10'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            <Textarea
              id="manual-body"
              label="Message"
              rows={4}
              placeholder={`Write a message for ${member.full_name.split(' ')[0]}...`}
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
            />

            <Button
              variant="primary"
              size="md"
              loading={manualMsgMutation.isPending}
              disabled={!manualText.trim()}
              onClick={() => manualMsgMutation.mutate()}
              icon={<PaperPlaneTilt weight="light" size={18} />}
            >
              {manualChannel === 'whatsapp'
                ? 'Open WhatsApp & save'
                : delayMinutes > 0
                  ? `Schedule in ${delayMinutes} min`
                  : 'Send email'}
            </Button>
          </Card>

          <Card variant="dark" className="lg:col-span-7">
            <h2 className="font-display text-[20px] font-bold mb-4">Message history</h2>
            {messages.length === 0 ? (
              <EmptyState title="No messages sent to this member yet." />
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {messages.map((msg) => (
                  <div key={msg.id} className="py-3.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13px] font-medium text-[#E6FF3F] capitalize">
                        {msg.channel} · {msg.type.replace('_', ' ')}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] text-[#A8A8A2]">
                          {formatHuman(msg.planned_for)} · <span className="capitalize">{msg.status}</span>
                          {msg.status === 'queued' && msg.scheduled_at ? ` · scheduled ${formatPKDateTime(msg.scheduled_at)}` : ''}
                          {msg.sent_at ? ` · sent ${formatPKDateTime(msg.sent_at)}` : ''}
                        </span>
                        {msg.channel === 'email' ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setEmailPreview({
                                subject: msg.subject || 'Fitness Freaks',
                                toAddress: msg.to_address ?? member.email,
                                memberName: member.full_name,
                                body: msg.body,
                                html: msg.html,
                                status: msg.status,
                                scheduledAt: msg.scheduled_at,
                                sentAt: msg.sent_at,
                              })
                            }
                            icon={<Eye weight="light" size={16} />}
                          >
                            Preview
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    {msg.subject ? <p className="text-[14px] font-medium text-[#F4F4F0]">{msg.subject}</p> : null}
                    <p className="text-[14px] text-[#A8A8A2] whitespace-pre-wrap">{msg.body}</p>
                    {msg.error ? <p className="text-[13px] text-[#FF5A1F]">{msg.error}</p> : null}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* Notes Tab */}
      {tab === 'notes' ? (
        <Card variant="dark" className="space-y-4">
          <Textarea
            id="member-notes"
            label="Staff notes"
            rows={6}
            placeholder="Write notes about this member (autosaves when you click away)..."
            value={notesDraft}
            onChange={(e) => setNotesDraft(e.target.value)}
            onBlur={saveNotes}
          />
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-[#6F6F6A]">{notesSaving ? 'Saving...' : 'Saved automatically'}</span>
            <Button variant="secondary" size="sm" loading={notesSaving} onClick={saveNotes}>
              Save notes
            </Button>
          </div>
        </Card>
      ) : null}

      {/* Attendance Tab */}
      {tab === 'attendance' && featureAttendance ? <MemberAttendanceTab memberId={member.id} /> : null}

      {/* Dialogs */}
      <Dialog open={freezeOpen} onClose={() => setFreezeOpen(false)} title="Freeze membership">
        <div className="space-y-4">
          <p className="text-[14px] text-[#A8A8A2]">
            Freezing stops all automated reminders and pauses the next due date until you unfreeze.
          </p>
          <DatePicker id="freeze-start" label="Start freeze from" value={freezeDate} onChange={setFreezeDate} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setFreezeOpen(false)}>Cancel</Button>
            <Button variant="primary" loading={freezeMutation.isPending} onClick={() => freezeMutation.mutate()}>
              Freeze
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={reactivateOpen} onClose={() => setReactivateOpen(false)} title="Reactivate member">
        <div className="space-y-4">
          <DatePicker id="reactivate-due" label="Next due date" value={reactivateDue} onChange={setReactivateDue} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setReactivateOpen(false)}>Cancel</Button>
            <Button variant="primary" loading={reactivateMutation.isPending} onClick={() => reactivateMutation.mutate()}>
              Reactivate
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={promiseOpen} onClose={() => setPromiseOpen(false)} title="Promise to pay">
        <div className="space-y-4">
          <DatePicker
            id="promise-date"
            label="Member will pay on"
            value={promiseDate}
            min={addDaysClient(todayStr, 1)}
            max={addDaysClient(todayStr, 30)}
            onChange={setPromiseDate}
          />
          <Input
            id="promise-note"
            label="Note (optional)"
            value={promiseNote}
            onChange={(e) => setPromiseNote(e.target.value)}
            placeholder="e.g. Salary arrives Friday"
          />
          <div className="flex justify-between gap-2 pt-2">
            {member.promise_until ? (
              <Button variant="ghost" onClick={() => promiseMutation.mutate(true)}>
                Clear promise
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setPromiseOpen(false)}>Cancel</Button>
              <Button variant="primary" loading={promiseMutation.isPending} onClick={() => promiseMutation.mutate(false)}>
                Save promise
              </Button>
            </div>
          </div>
        </div>
      </Dialog>

      <Dialog open={writeoffOpen} onClose={() => setWriteoffOpen(false)} title="Write off unpaid fees">
        <div className="space-y-4">
          <p className="text-[14px] text-[#A8A8A2]">
            This marks all open unpaid fees up to today as written off. Reason is saved in the activity log.
          </p>
          <Input
            id="writeoff-reason"
            label="Reason (at least 5 characters)"
            value={writeoffReason}
            onChange={(e) => setWriteoffReason(e.target.value)}
            placeholder="e.g. Left city, agreed to waive"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setWriteoffOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={writeoffReason.trim().length < 5}
              loading={writeoffMutation.isPending}
              onClick={() => writeoffMutation.mutate()}
            >
              Write off
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={Boolean(voidTargetId)} onClose={() => setVoidTargetId(null)} title="Void payment">
        <div className="space-y-4">
          <p className="text-[14px] text-[#A8A8A2]">
            The payment stays in history as voided, and the fee cycle becomes unpaid again.
          </p>
          <Input
            id="void-reason"
            label="Reason (at least 5 characters)"
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder="e.g. Entered on wrong member"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setVoidTargetId(null)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={voidReason.trim().length < 5}
              loading={voidMutation.isPending}
              onClick={() => voidMutation.mutate()}
            >
              Void payment
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={removeOpen} onClose={() => setRemoveOpen(false)} title="Remove member">
        <div className="space-y-4">
          <p className="text-[14px] text-[#A8A8A2]">
            Remove {member.full_name} completely? This only works because they have zero payment records.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRemoveOpen(false)}>Cancel</Button>
            <Button variant="danger" loading={removeMutation.isPending} onClick={() => removeMutation.mutate()}>
              Remove
            </Button>
          </div>
        </div>
      </Dialog>

      <EmailPreviewDialog preview={emailPreview} onClose={() => setEmailPreview(null)} />
    </div>
  );
};
