import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowClockwise,
  Copy,
  Eye,
  PaperPlaneTilt,
  SkipForward,
  WhatsappLogo,
} from '@phosphor-icons/react';
import { apiFetch } from '../lib/api';
import {
  formatCount,
  formatHuman,
  formatPhoneLocal,
  formatPKDateTime,
  formatRs,
  whatsappDigits,
} from '../lib/format';
import { EmailPreviewDialog, type EmailPreviewPayload } from '../components/EmailPreviewDialog';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input, Tabs } from '../components/ui/Controls';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/Feedback';
import { useToast } from '../components/ui/Toast';

interface MessageRow {
  id: string;
  member_id: string;
  member_name: string | null;
  member_code: string | null;
  member_phone: string | null;
  has_photo: number;
  type: string;
  channel: string;
  planned_for: string;
  status: string;
  subject: string | null;
  body: string;
  html?: string | null;
  to_address: string | null;
  error: string | null;
  days_late: number | null;
  amount: number | null;
  scheduled_at: string | null;
  sent_at: string | null;
  sent_by: string | null;
}

interface SummaryData {
  plannedToday: number;
  emailsSent: number;
  emailsFailed: number;
  emailsQueued: number;
  whatsappPending: number;
  whatsappSent: number;
}

const TYPE_LABELS: Record<string, string> = {
  overdue: 'Overdue reminder',
  pre_due: '2 days before due',
  due_today: 'Due today',
  paid_confirmation: 'Thank you',
  manual: 'Manual message',
};

export const MessagesPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'emails' ? 'emails' : searchParams.get('tab') === 'history' ? 'history' : 'whatsapp';
  const [tab, setTab] = useState<'whatsapp' | 'emails' | 'history'>(initialTab);
  const [emailStatusFilter, setEmailStatusFilter] = useState<'all' | 'queued' | 'sent' | 'failed'>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [skipId, setSkipId] = useState<string | null>(null);
  const [skipReason, setSkipReason] = useState('');
  const [emailPreview, setEmailPreview] = useState<EmailPreviewPayload | null>(null);

  const qc = useQueryClient();
  const { showToast } = useToast();

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'emails' || t === 'history' || t === 'whatsapp') setTab(t);
  }, [searchParams]);

  const changeTab = (next: 'whatsapp' | 'emails' | 'history') => {
    setTab(next);
    const p = new URLSearchParams(searchParams);
    p.set('tab', next);
    setSearchParams(p, { replace: true });
  };

  const { data: summary } = useQuery({
    queryKey: ['messages', 'summary'],
    queryFn: () => apiFetch<SummaryData>('/api/messages/summary'),
    refetchInterval: 15_000,
  });

  const {
    data: waData,
    isLoading: waLoading,
    error: waError,
    refetch: refetchWa,
  } = useQuery({
    queryKey: ['messages', 'whatsapp-pending'],
    queryFn: () => apiFetch<{ messages: MessageRow[] }>('/api/messages?channel=whatsapp&status=pending'),
  });

  const { data: emailData, isLoading: emailLoading } = useQuery({
    queryKey: ['messages', 'emails', emailStatusFilter],
    queryFn: () =>
      apiFetch<{ messages: MessageRow[] }>(
        `/api/messages?channel=email${emailStatusFilter !== 'all' ? `&status=${emailStatusFilter}` : ''}`
      ),
    enabled: tab === 'emails',
    refetchInterval: 15_000,
  });

  const { data: historyData, isLoading: historyLoading } = useQuery({
    queryKey: ['messages', 'history', historySearch],
    queryFn: () =>
      apiFetch<{ messages: MessageRow[] }>(
        `/api/messages${historySearch.trim() ? `?search=${encodeURIComponent(historySearch.trim())}` : ''}`
      ),
    enabled: tab === 'history',
  });

  const invalidateMessages = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['messages'] }),
      qc.invalidateQueries({ queryKey: ['today'] }),
    ]);
  };

  const sendWhatsApp = async (msg: MessageRow) => {
    if (!msg.member_phone) return;
    const digits = whatsappDigits(msg.member_phone);
    window.open(`https://wa.me/${digits}?text=${encodeURIComponent(msg.body)}`, '_blank', 'noopener,noreferrer');

    // Optimistically remove from queue
    qc.setQueryData<{ messages: MessageRow[] }>(['messages', 'whatsapp-pending'], (old) =>
      old ? { messages: old.messages.filter((m) => m.id !== msg.id) } : old
    );

    try {
      await apiFetch(`/api/messages/${msg.id}/whatsapp-sent`, { method: 'POST' });
      await invalidateMessages();
      showToast({
        message: `Marked sent for ${msg.member_name ?? 'member'}.`,
        tone: 'success',
        durationMs: 8000,
        actionLabel: 'Undo',
        onAction: async () => {
          await apiFetch(`/api/messages/${msg.id}/undo`, { method: 'POST' });
          await invalidateMessages();
        },
      });
    } catch (err) {
      await invalidateMessages();
      showToast({ message: (err as Error).message, tone: 'danger' });
    }
  };

  const skipMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/messages/${skipId}/whatsapp-skip`, {
        method: 'POST',
        body: JSON.stringify({ reason: skipReason.trim() || 'Skipped by staff' }),
      }),
    onSuccess: async () => {
      setSkipId(null);
      setSkipReason('');
      await invalidateMessages();
      showToast({ message: 'Message skipped.' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const sendQueuedMutation = useMutation({
    mutationFn: () => apiFetch<{ sent: number; failed: number }>('/api/messages/send-queued', { method: 'POST' }),
    onSuccess: async (res) => {
      await invalidateMessages();
      showToast({ message: `Sent ${res.sent} emails (${res.failed} failed).`, tone: res.failed > 0 ? 'danger' : 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const retryOneMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/messages/${id}/retry`, { method: 'POST' }),
    onSuccess: async () => {
      await invalidateMessages();
      showToast({ message: 'Email sent.', tone: 'success' });
    },
    onError: async (err: Error) => {
      await invalidateMessages();
      showToast({ message: err.message, tone: 'danger' });
    },
  });

  const retryAllFailedMutation = useMutation({
    mutationFn: () => apiFetch<{ sent: number; failed: number }>('/api/messages/retry-failed', { method: 'POST' }),
    onSuccess: async (res) => {
      await invalidateMessages();
      showToast({ message: `Retried failed emails: ${res.sent} sent, ${res.failed} failed.` });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const pendingQueue = waData?.messages ?? [];

  // Keyboard Enter sends top queued WhatsApp item when on WhatsApp tab
  useEffect(() => {
    if (tab !== 'whatsapp' || pendingQueue.length === 0 || skipId) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON')) return;
      if (e.key === 'Enter') {
        const firstWithPhone = pendingQueue.find((m) => Boolean(m.member_phone));
        if (firstWithPhone) {
          e.preventDefault();
          sendWhatsApp(firstWithPhone);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, pendingQueue, skipId]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] sm:text-[36px] font-bold">Messages</h1>
          <p className="mt-1 text-[14px] text-[#A8A8A2]">
            Emails send automatically. WhatsApp messages are prepared here for one tap.
          </p>
        </div>

        {tab === 'whatsapp' && pendingQueue.some((m) => m.member_phone) ? (
          <Button
            variant="primary"
            size="lg"
            magnetic
            className="w-full sm:w-auto"
            onClick={() => {
              const next = pendingQueue.find((m) => Boolean(m.member_phone));
              if (next) sendWhatsApp(next);
            }}
            icon={<WhatsappLogo weight="light" size={20} />}
          >
            Send next
          </Button>
        ) : null}
      </div>

      {/* 6-counter overview strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          ['Planned today', summary?.plannedToday ?? 0, 'text-[#F4F4F0]'],
          ['Emails sent', summary?.emailsSent ?? 0, 'text-[#E6FF3F]'],
          ['Emails failed', summary?.emailsFailed ?? 0, 'text-[#FF3B1F]'],
          ['Emails queued', summary?.emailsQueued ?? 0, 'text-[#F4F4F0]'],
          ['WhatsApp waiting', summary?.whatsappPending ?? 0, 'text-[#E6FF3F]'],
          ['WhatsApp sent', summary?.whatsappSent ?? 0, 'text-[#F4F4F0]'],
        ].map(([label, val, cls]) => (
          <Card key={String(label)} variant="dark" className="p-4">
            <p className="text-[13px] text-[#A8A8A2]">{label}</p>
            <p className={`mt-1 font-num text-[26px] font-semibold ${cls}`}>{formatCount(Number(val))}</p>
          </Card>
        ))}
      </div>

      <Tabs
        value={tab}
        onChange={changeTab}
        tabs={[
          { value: 'whatsapp', label: 'WhatsApp to send', count: pendingQueue.length },
          { value: 'emails', label: 'Emails' },
          { value: 'history', label: 'History' },
        ]}
      />

      {/* Tab 1: WhatsApp queue */}
      {tab === 'whatsapp' ? (
        waLoading ? (
          <Skeleton className="h-64 rounded-[28px]" />
        ) : waError ? (
          <ErrorState message={(waError as Error).message} onRetry={() => refetchWa()} />
        ) : pendingQueue.length === 0 ? (
          <Card variant="dark">
            <EmptyState title="All WhatsApp messages are sent for today." />
          </Card>
        ) : (
          <div className="space-y-4">
            {pendingQueue.map((msg) => (
              <Card key={msg.id} variant="dark" className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <Avatar
                      memberId={msg.member_id}
                      memberCode={msg.member_code ?? undefined}
                      name={msg.member_name ?? 'Member'}
                      hasPhoto={Boolean(msg.has_photo)}
                      size={46}
                    />
                    <div>
                      <Link
                        to={`/members/${msg.member_id}`}
                        className="text-[16px] font-medium text-[#F4F4F0] hover:text-[#E6FF3F]"
                      >
                        {msg.member_name ?? 'Member'}
                      </Link>
                      <p className="text-[13px] text-[#A8A8A2]">
                        {TYPE_LABELS[msg.type] ?? msg.type}
                        {msg.days_late ? ` · ${msg.days_late}d late` : ''}
                        {msg.amount ? ` · ${formatRs(msg.amount)}` : ''} · {formatHuman(msg.planned_for)}
                      </p>
                    </div>
                  </div>
                  <span className="font-num text-[14px] text-[#A8A8A2]">
                    {msg.member_phone ? formatPhoneLocal(msg.member_phone) : 'No phone number'}
                  </span>
                </div>

                <div className="rounded-2xl bg-[#1A1A1A] border border-white/[0.06] p-4 text-[15px] text-[#F4F4F0] leading-relaxed whitespace-pre-wrap">
                  {msg.body}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard?.writeText(msg.body);
                        showToast({ message: 'Message text copied.' });
                      }}
                      icon={<Copy weight="light" size={16} />}
                    >
                      Copy text
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setSkipId(msg.id)}
                      icon={<SkipForward weight="light" size={16} />}
                    >
                      Skip
                    </Button>
                  </div>

                  {msg.member_phone ? (
                    <Button
                      variant="primary"
                      size="md"
                      className="w-full sm:w-auto"
                      onClick={() => sendWhatsApp(msg)}
                      icon={<WhatsappLogo weight="light" size={19} />}
                    >
                      Send on WhatsApp
                    </Button>
                  ) : (
                    <Link to={`/members/${msg.member_id}`} className="w-full sm:w-auto">
                      <Button variant="secondary" size="md" className="w-full sm:w-auto">
                        Add phone
                      </Button>
                    </Link>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )
      ) : null}

      {/* Tab 2: Emails */}
      {tab === 'emails' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 pb-1 sm:mx-0 sm:px-0 sm:pb-0 sm:flex-wrap w-[calc(100%+1.75rem)] sm:w-auto">
              {(['all', 'queued', 'sent', 'failed'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setEmailStatusFilter(s)}
                  className={`min-h-[40px] rounded-full px-4 text-[14px] font-medium capitalize border whitespace-nowrap shrink-0 transition-colors ${
                    emailStatusFilter === s
                      ? 'bg-[#E6FF3F] text-[#0E0E0E] border-[#E6FF3F]'
                      : 'bg-[#121212] text-[#A8A8A2] border-white/[0.08]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 w-full sm:w-auto">
              <Button
                variant="secondary"
                size="sm"
                className="flex-1 sm:flex-none"
                loading={sendQueuedMutation.isPending}
                onClick={() => sendQueuedMutation.mutate()}
                icon={<PaperPlaneTilt weight="light" size={16} />}
              >
                Send queued
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="flex-1 sm:flex-none"
                loading={retryAllFailedMutation.isPending}
                onClick={() => retryAllFailedMutation.mutate()}
                icon={<ArrowClockwise weight="light" size={16} />}
              >
                Retry failed
              </Button>
            </div>
          </div>

          {emailLoading ? (
            <Skeleton className="h-64 rounded-[28px]" />
          ) : (emailData?.messages ?? []).length === 0 ? (
            <Card variant="dark">
              <EmptyState title="No emails in this filter." />
            </Card>
          ) : (
            <Card variant="dark" className="divide-y divide-white/[0.06] py-2">
              {emailData!.messages.map((m) => (
                <div key={m.id} className="py-4 flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link to={`/members/${m.member_id}`} className="text-[15px] font-medium text-[#F4F4F0] hover:text-[#E6FF3F]">
                        {m.member_name ?? 'Member'}
                      </Link>
                      <span className="text-[13px] text-[#6F6F6A] truncate max-w-full">{m.to_address || 'No email'}</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[12px] capitalize ${
                          m.status === 'sent'
                            ? 'bg-[#E6FF3F]/15 text-[#E6FF3F]'
                            : m.status === 'failed'
                              ? 'bg-[#260B08] text-[#FF3B1F]'
                              : 'bg-white/10 text-[#A8A8A2]'
                        }`}
                      >
                        {m.status}
                      </span>
                    </div>
                    <p className="text-[14px] text-[#F4F4F0]">{m.subject}</p>
                    <p className="text-[13px] text-[#A8A8A2]">
                      {formatHuman(m.planned_for)} · {TYPE_LABELS[m.type] ?? m.type}
                      {m.status === 'queued' && m.scheduled_at ? ` · scheduled for ${formatPKDateTime(m.scheduled_at)}` : ''}
                      {m.sent_at ? ` · sent ${formatPKDateTime(m.sent_at)}` : ''}
                    </p>
                    {m.error ? <p className="text-[13px] text-[#FF5A1F]">{m.error}</p> : null}
                  </div>
                  <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setEmailPreview({
                          subject: m.subject || 'Fitness Freaks',
                          toAddress: m.to_address,
                          memberName: m.member_name,
                          body: m.body,
                          html: m.html,
                          status: m.status,
                          scheduledAt: m.scheduled_at,
                          sentAt: m.sent_at,
                        })
                      }
                      icon={<Eye weight="light" size={16} />}
                    >
                      Preview
                    </Button>
                    {(m.status === 'failed' || m.status === 'queued') ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={retryOneMutation.isPending}
                        onClick={() => retryOneMutation.mutate(m.id)}
                      >
                        {m.status === 'failed' ? 'Retry' : 'Send now'}
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </Card>
          )}
        </div>
      ) : null}

      {/* Tab 3: Full searchable history */}
      {tab === 'history' ? (
        <div className="space-y-4">
          <Input
            id="msg-history-search"
            placeholder="Search by member name, code, or message text..."
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
          />
          {historyLoading ? (
            <Skeleton className="h-64 rounded-[28px]" />
          ) : (historyData?.messages ?? []).length === 0 ? (
            <Card variant="dark">
              <EmptyState title="No messages found." />
            </Card>
          ) : (
            <Card variant="dark" className="divide-y divide-white/[0.06] py-2">
              {historyData!.messages.map((m) => (
                <div key={m.id} className="py-3.5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link to={`/members/${m.member_id}`} className="text-[15px] font-medium text-[#F4F4F0] hover:text-[#E6FF3F]">
                      {m.member_name ?? 'Member'}{' '}
                      <span className="text-[13px] text-[#A8A8A2] capitalize">
                        · {m.channel} · {TYPE_LABELS[m.type] ?? m.type}
                      </span>
                    </Link>
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] text-[#A8A8A2]">
                        {formatHuman(m.planned_for)} · <span className="capitalize">{m.status}</span>
                        {m.status === 'queued' && m.scheduled_at ? ` (${formatPKDateTime(m.scheduled_at)})` : ''}
                      </span>
                      {m.channel === 'email' ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setEmailPreview({
                              subject: m.subject || 'Fitness Freaks',
                              toAddress: m.to_address,
                              memberName: m.member_name,
                              body: m.body,
                              html: m.html,
                              status: m.status,
                              scheduledAt: m.scheduled_at,
                              sentAt: m.sent_at,
                            })
                          }
                          icon={<Eye weight="light" size={16} />}
                        >
                          Preview
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <p className="text-[14px] text-[#A8A8A2]">{m.body}</p>
                </div>
              ))}
            </Card>
          )}
        </div>
      ) : null}

      <Dialog open={Boolean(skipId)} onClose={() => setSkipId(null)} title="Skip WhatsApp message">
        <div className="space-y-4">
          <Input
            id="skip-reason"
            label="Reason (optional)"
            placeholder="e.g. Spoke in person at reception"
            value={skipReason}
            onChange={(e) => setSkipReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSkipId(null)}>Cancel</Button>
            <Button variant="primary" loading={skipMutation.isPending} onClick={() => skipMutation.mutate()}>
              Skip message
            </Button>
          </div>
        </div>
      </Dialog>

      <EmailPreviewDialog preview={emailPreview} onClose={() => setEmailPreview(null)} />
    </div>
  );
};
