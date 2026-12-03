import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle,
  DownloadSimple,
  EnvelopeSimple,
  Eye,
  Key,
  SignOut,
  Trash,
  Warning,
} from '@phosphor-icons/react';
import { apiFetch } from '../lib/api';
import { formatPKDateTime, resizeAndCompressPhoto } from '../lib/format';
import { readUIPrefs, writeUIPrefs } from '../lib/prefs';
import { EmailPreviewDialog, type EmailPreviewPayload } from '../components/EmailPreviewDialog';
import { usePortal } from '../components/PortalContext';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input, Switch, Textarea } from '../components/ui/Controls';
import { Dialog } from '../components/ui/Dialog';
import { ErrorState, Skeleton } from '../components/ui/Feedback';
import { useToast } from '../components/ui/Toast';

type TemplateKey =
  | 'pre_due'
  | 'paid_confirmation'
  | 'overdue_2_4'
  | 'overdue_5_9'
  | 'overdue_10_plus'
  | 'due_today';

interface TemplateItem {
  emailSubject: string;
  emailBody: string;
  whatsappBody: string;
  emailHtml?: string;
}

interface SettingsResponse {
  settings: {
    gym_name: string;
    gym_address: string;
    gym_section: string;
    gym_phone: string;
    default_fee: number;
    pre_due_days: number;
    overdue_start_days: number;
    due_day_nudge_enabled: boolean;
    messaging_enabled: boolean;
    email_enabled: boolean;
    daily_email_cap: number;
    owner_report_emails: string[];
    report_also_to_manager: boolean;
    weekly_report_enabled: boolean;
    email_state: 'ok' | 'needs_app_password';
    logo_data: string | null;
    templates: Record<TemplateKey, TemplateItem>;
  };
  team: Array<{
    id: string;
    username: string;
    full_name: string;
    role: string;
    email: string | null;
    last_login_at: string | null;
  }>;
  appVersion: string;
  buildDate: string;
}

const TEMPLATE_META: Array<{ key: TemplateKey; title: string; hint: string }> = [
  { key: 'pre_due', title: '2 days before due', hint: 'Sent 2 days before the due date.' },
  { key: 'paid_confirmation', title: 'Payment thank-you', hint: 'Sent immediately when marked paid.' },
  { key: 'overdue_2_4', title: 'Overdue (days 2 to 4)', hint: 'Polite, lighthearted check-in.' },
  { key: 'overdue_5_9', title: 'Overdue (days 5 to 9)', hint: 'Firm and friendly reminder.' },
  { key: 'overdue_10_plus', title: 'Overdue (day 10+)', hint: 'Direct notice with total owed.' },
  { key: 'due_today', title: 'Due today nudge', hint: 'Optional nudge on the exact due day.' },
];

export const SettingsPage: React.FC = () => {
  const { user, setUser } = usePortal();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<SettingsResponse>('/api/settings'),
  });

  const [form, setForm] = useState<SettingsResponse['settings'] | null>(null);
  const [reportEmailsText, setReportEmailsText] = useState('');
  const [appPassInput, setAppPassInput] = useState('');

  // Team & password forms
  const [myName, setMyName] = useState(user.full_name);
  const [myEmail, setMyEmail] = useState(user.email ?? '');
  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [tempPasswordModal, setTempPasswordModal] = useState<{ userName: string; temporaryPassword: string } | null>(null);

  // Template preview state
  const [previewMap, setPreviewMap] = useState<Record<string, TemplateItem>>({});
  const [emailPreview, setEmailPreview] = useState<EmailPreviewPayload | null>(null);

  // Remove test members modal
  const [removeTestOpen, setRemoveTestOpen] = useState(false);
  const [removeConfirm, setRemoveConfirm] = useState('');

  // UI preferences
  const [uiPrefs, setUiPrefs] = useState(() => readUIPrefs());

  useEffect(() => {
    if (data?.settings) {
      setForm(data.settings);
      setReportEmailsText(data.settings.owner_report_emails.join(', '));
    }
  }, [data?.settings]);

  useEffect(() => {
    setMyName(user.full_name);
    setMyEmail(user.email ?? '');
  }, [user.full_name, user.email]);

  const saveSettingsMutation = useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      apiFetch('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['settings'] }),
        qc.invalidateQueries({ queryKey: ['today'] }),
      ]);
      showToast({ message: 'Settings saved.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const verifyAppPassMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/settings/app-password', {
        method: 'POST',
        body: JSON.stringify({ app_password: appPassInput }),
      }),
    onSuccess: async () => {
      setAppPassInput('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['settings'] }),
        qc.invalidateQueries({ queryKey: ['today'] }),
      ]);
      showToast({ message: 'Gmail connected and verified.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const testEmailMutation = useMutation({
    mutationFn: () => apiFetch<{ sentTo: string }>('/api/settings/test-email', { method: 'POST' }),
    onSuccess: (res) => showToast({ message: `Test email sent to ${res.sentTo}.`, tone: 'success' }),
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const saveProfileMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ full_name: string; email: string | null }>('/api/settings/team/me', {
        method: 'PATCH',
        body: JSON.stringify({ full_name: myName.trim(), email: myEmail.trim() || null }),
      }),
    onSuccess: async (res) => {
      setUser((u) => (u ? { ...u, full_name: res.full_name, email: res.email } : u));
      await qc.invalidateQueries({ queryKey: ['settings'] });
      showToast({ message: 'Profile updated.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const changePassMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: currPass, newPassword: newPass }),
      }),
    onSuccess: () => {
      setCurrPass('');
      setNewPass('');
      showToast({ message: 'Password updated.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const resetOtherPassMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ temporaryPassword: string; userName: string }>(`/api/settings/team/${id}/reset-password`, {
        method: 'POST',
      }),
    onSuccess: (res) => setTempPasswordModal(res),
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const signOutOthersMutation = useMutation({
    mutationFn: () => apiFetch('/api/settings/signout-others', { method: 'POST' }),
    onSuccess: () => showToast({ message: 'All other devices signed out.', tone: 'success' }),
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const removeTestMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ removed: number }>('/api/settings/remove-test-members', {
        method: 'POST',
        body: JSON.stringify({ confirm: removeConfirm }),
      }),
    onSuccess: async (res) => {
      setRemoveTestOpen(false);
      setRemoveConfirm('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['members'] }),
        qc.invalidateQueries({ queryKey: ['today'] }),
      ]);
      showToast({ message: `Removed ${res.removed} test members.`, tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const handleLogoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !form) return;
    try {
      const compressed = await resizeAndCompressPhoto(file);
      setForm({ ...form, logo_data: compressed });
      saveSettingsMutation.mutate({ logo_data: compressed });
    } catch (err) {
      showToast({ message: (err as Error).message, tone: 'danger' });
    }
  };

  const previewTemplate = async (key: TemplateKey, openVisual = false) => {
    if (!form) return;
    try {
      const t = form.templates[key];
      const res = await apiFetch<TemplateItem>('/api/settings/templates/preview', {
        method: 'POST',
        body: JSON.stringify({
          templateKey: key,
          emailSubject: t.emailSubject,
          emailBody: t.emailBody,
          whatsappBody: t.whatsappBody,
        }),
      });
      setPreviewMap((m) => ({ ...m, [key]: res }));
      if (openVisual) {
        setEmailPreview({
          subject: res.emailSubject,
          body: res.emailBody,
          html: res.emailHtml,
          toAddress: 'member@example.com',
          memberName: 'Sample Member',
          status: 'queued',
        });
      }
    } catch (err) {
      showToast({ message: (err as Error).message, tone: 'danger' });
    }
  };

  if (isLoading || !form) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-14 w-64" />
        <Skeleton className="h-96 w-full rounded-[28px]" />
      </div>
    );
  }

  if (error || !data) {
    return <ErrorState message={(error as Error)?.message ?? 'Could not load settings.'} onRetry={() => refetch()} />;
  }

  const navLinks = [
    ['#gym', 'Gym'],
    ['#fees', 'Fees'],
    ['#messages', 'Messages'],
    ['#email', 'Email'],
    ['#reports', 'Reports'],
    ['#team', 'Team'],
    ['#data', 'Data'],
    ['#security', 'Security'],
    ['#appearance', 'Appearance'],
    ['#about', 'About'],
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[28px] sm:text-[36px] font-bold">Settings</h1>
        <p className="mt-1 text-[14px] text-[#A8A8A2]">Gym details, fee rules, Gmail connection, templates, and backups</p>
      </div>

      <div className="lg:hidden flex items-center gap-2 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 pb-1">
        {navLinks.map(([href, label]) => (
          <a
            key={href}
            href={href}
            className="min-h-[38px] inline-flex items-center rounded-full bg-[#121212] border border-white/[0.08] px-3.5 text-[13px] font-medium text-[#A8A8A2] hover:text-[#F4F4F0] whitespace-nowrap shrink-0"
          >
            {label}
          </a>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:block lg:col-span-3 sticky top-24 space-y-1">
          {navLinks.map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="block rounded-2xl px-4 py-2.5 text-[14px] text-[#A8A8A2] hover:bg-white/[0.04] hover:text-[#F4F4F0]"
            >
              {label}
            </a>
          ))}
        </aside>

        <div className="lg:col-span-9 space-y-6">
          {/* 1. Gym */}
          <Card id="gym" variant="dark" className="space-y-4">
            <h2 className="font-display text-[20px] font-bold">Gym details</h2>
            <div className="flex items-center gap-4">
              {form.logo_data ? (
                <img src={form.logo_data} alt="Gym logo" className="h-16 w-16 rounded-2xl object-cover border border-white/15" />
              ) : (
                <div className="h-16 w-16 rounded-2xl bg-[#1A1A1A] border border-white/10 flex items-center justify-center font-display text-[#E6FF3F]">
                  FF
                </div>
              )}
              <label className="inline-flex min-h-[42px] items-center rounded-full bg-[#1A1A1A] border border-white/10 px-4 text-[14px] cursor-pointer hover:bg-[#242424]">
                Upload logo
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleLogoPick} className="hidden" />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                id="s-gym-name"
                label="Gym name"
                value={form.gym_name}
                onChange={(e) => setForm({ ...form, gym_name: e.target.value })}
              />
              <Input
                id="s-gym-section"
                label="Section"
                value={form.gym_section}
                onChange={(e) => setForm({ ...form, gym_section: e.target.value })}
              />
              <Input
                id="s-gym-addr"
                label="Address"
                value={form.gym_address}
                onChange={(e) => setForm({ ...form, gym_address: e.target.value })}
              />
              <Input
                id="s-gym-phone"
                label="Gym phone (shown in messages)"
                value={form.gym_phone}
                onChange={(e) => setForm({ ...form, gym_phone: e.target.value })}
              />
            </div>

            <div className="flex justify-end">
              <Button
                variant="primary"
                loading={saveSettingsMutation.isPending}
                onClick={() =>
                  saveSettingsMutation.mutate({
                    gym_name: form.gym_name,
                    gym_section: form.gym_section,
                    gym_address: form.gym_address,
                    gym_phone: form.gym_phone,
                  })
                }
              >
                Save gym details
              </Button>
            </div>
          </Card>

          {/* 2. Fees */}
          <Card id="fees" variant="dark" className="space-y-4">
            <h2 className="font-display text-[20px] font-bold">Fees & timing</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Input
                id="s-default-fee"
                label="Default monthly fee (Rs)"
                inputMode="numeric"
                value={String(form.default_fee)}
                onChange={(e) => setForm({ ...form, default_fee: Number(e.target.value.replace(/[^\d]/g, '')) || 0 })}
                className="font-num"
              />
              <Input
                id="s-pre-due"
                label="Pre-due reminder (days before)"
                inputMode="numeric"
                value={String(form.pre_due_days)}
                onChange={(e) => setForm({ ...form, pre_due_days: Number(e.target.value.replace(/[^\d]/g, '')) || 2 })}
                className="font-num"
              />
              <Input
                id="s-overdue-start"
                label="Overdue starts (days after due)"
                inputMode="numeric"
                value={String(form.overdue_start_days)}
                onChange={(e) =>
                  setForm({ ...form, overdue_start_days: Number(e.target.value.replace(/[^\d]/g, '')) || 2 })
                }
                className="font-num"
              />
            </div>
            <div className="flex justify-end">
              <Button
                variant="primary"
                loading={saveSettingsMutation.isPending}
                onClick={() =>
                  saveSettingsMutation.mutate({
                    default_fee: form.default_fee,
                    pre_due_days: Math.min(7, Math.max(1, form.pre_due_days)),
                    overdue_start_days: Math.min(7, Math.max(1, form.overdue_start_days)),
                  })
                }
              >
                Save fee rules
              </Button>
            </div>
          </Card>

          {/* 3. Messages & Templates */}
          <Card id="messages" variant="dark" className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-[20px] font-bold">Messages & templates</h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => saveSettingsMutation.mutate({ reset_templates: true })}
              >
                Reset to defaults
              </Button>
            </div>

            <div className="divide-y divide-white/[0.06]">
              <Switch
                id="s-msg-enabled"
                label="Enable daily automated messages"
                checked={form.messaging_enabled}
                onChange={(v) => {
                  setForm({ ...form, messaging_enabled: v });
                  saveSettingsMutation.mutate({ messaging_enabled: v });
                }}
              />
              <Switch
                id="s-email-enabled"
                label="Send automatic emails"
                checked={form.email_enabled}
                onChange={(v) => {
                  setForm({ ...form, email_enabled: v });
                  saveSettingsMutation.mutate({ email_enabled: v });
                }}
              />
              <Switch
                id="s-due-day-nudge"
                label="Send extra nudge on exact due day"
                description="Off by default so members are not messaged too often."
                checked={form.due_day_nudge_enabled}
                onChange={(v) => {
                  setForm({ ...form, due_day_nudge_enabled: v });
                  saveSettingsMutation.mutate({ due_day_nudge_enabled: v });
                }}
              />
            </div>

            <div className="space-y-4 pt-2">
              {TEMPLATE_META.map((tm) => {
                const tpl = form.templates[tm.key];
                const preview = previewMap[tm.key];
                return (
                  <div key={tm.key} className="rounded-2xl bg-[#1A1A1A] border border-white/[0.08] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-[15px] font-semibold text-[#F4F4F0]">{tm.title}</h3>
                        <p className="text-[13px] text-[#A8A8A2]">{tm.hint}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button variant="secondary" size="sm" onClick={() => previewTemplate(tm.key, false)}>
                          Preview text
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => previewTemplate(tm.key, true)}
                          icon={<Eye weight="light" size={16} />}
                        >
                          Email look
                        </Button>
                      </div>
                    </div>

                    <Input
                      id={`tpl-subj-${tm.key}`}
                      label="Email subject"
                      value={tpl.emailSubject}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          templates: { ...form.templates, [tm.key]: { ...tpl, emailSubject: e.target.value } },
                        })
                      }
                    />
                    <Textarea
                      id={`tpl-ebody-${tm.key}`}
                      label="Email message"
                      rows={3}
                      value={tpl.emailBody}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          templates: { ...form.templates, [tm.key]: { ...tpl, emailBody: e.target.value } },
                        })
                      }
                    />
                    <Textarea
                      id={`tpl-wbody-${tm.key}`}
                      label="WhatsApp message"
                      rows={2}
                      value={tpl.whatsappBody}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          templates: { ...form.templates, [tm.key]: { ...tpl, whatsappBody: e.target.value } },
                        })
                      }
                    />

                    {preview ? (
                      <div className="rounded-xl bg-[#121212] border border-[#E6FF3F]/25 p-3 text-[13px] space-y-1">
                        <p className="text-[#E6FF3F] font-medium">Preview: {preview.emailSubject}</p>
                        <p className="text-[#F4F4F0]">{preview.emailBody}</p>
                        <p className="text-[#A8A8A2]">WhatsApp: {preview.whatsappBody}</p>
                      </div>
                    ) : null}
                  </div>
                );
              })}

              <div className="flex justify-end">
                <Button
                  variant="primary"
                  loading={saveSettingsMutation.isPending}
                  onClick={() => saveSettingsMutation.mutate({ templates: form.templates })}
                >
                  Save templates
                </Button>
              </div>
            </div>
          </Card>

          {/* 4. Email */}
          <Card id="email" variant="dark" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <EnvelopeSimple weight="light" size={24} className="text-[#E6FF3F]" />
                <div>
                  <h2 className="font-display text-[20px] font-bold">Gmail connection</h2>
                  <p className="text-[14px] text-[#A8A8A2]">Sending address: fitnessfreakspak@gmail.com</p>
                </div>
              </div>
              {form.email_state === 'ok' ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6FF3F]/15 px-3.5 py-1.5 text-[13px] font-medium text-[#E6FF3F]">
                  <CheckCircle weight="fill" size={16} />
                  Connected
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#260B08] px-3.5 py-1.5 text-[13px] font-medium text-[#FF5A1F]">
                  <Warning weight="light" size={16} />
                  Needs App Password
                </span>
              )}
            </div>

            {form.email_state === 'needs_app_password' ? (
              <div className="rounded-2xl bg-[#1A1A1A] border border-white/[0.08] p-4 text-[14px] text-[#A8A8A2] space-y-2">
                <p className="text-[#F4F4F0] font-medium">4 steps to get a Gmail App Password:</p>
                <p>1. Open the Google Account for fitnessfreakspak@gmail.com.</p>
                <p>2. Go to Security and make sure 2-Step Verification is on.</p>
                <p>3. Search for "App passwords", create one named "Fitness Freaks Portal".</p>
                <p>4. Paste the 16-letter code below and click Verify & save.</p>
              </div>
            ) : null}

            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[240px]">
                <Input
                  id="s-app-pass"
                  label={form.email_state === 'ok' ? 'Replace Gmail App Password (optional)' : 'Paste 16-letter App Password'}
                  type="password"
                  placeholder="xxxx xxxx xxxx xxxx"
                  value={appPassInput}
                  onChange={(e) => setAppPassInput(e.target.value)}
                />
              </div>
              <Button
                variant="primary"
                disabled={appPassInput.trim().length < 8}
                loading={verifyAppPassMutation.isPending}
                onClick={() => verifyAppPassMutation.mutate()}
              >
                Verify & save
              </Button>
              <Button
                variant="secondary"
                loading={testEmailMutation.isPending}
                onClick={() => testEmailMutation.mutate()}
              >
                Send test email
              </Button>
            </div>
          </Card>

          {/* 5. Reports */}
          <Card id="reports" variant="dark" className="space-y-4">
            <h2 className="font-display text-[20px] font-bold">Weekly reports</h2>
            <Input
              id="s-report-emails"
              label="Owner report email(s), comma separated"
              value={reportEmailsText}
              onChange={(e) => setReportEmailsText(e.target.value)}
            />
            <Switch
              id="s-report-mgr"
              label="Also send weekly report to Haroon (manager)"
              checked={form.report_also_to_manager}
              onChange={(v) => setForm({ ...form, report_also_to_manager: v })}
            />
            <Switch
              id="s-report-enabled"
              label="Send weekly report every Sunday at 9 PM"
              checked={form.weekly_report_enabled}
              onChange={(v) => setForm({ ...form, weekly_report_enabled: v })}
            />
            <div className="flex justify-end">
              <Button
                variant="primary"
                loading={saveSettingsMutation.isPending}
                onClick={() =>
                  saveSettingsMutation.mutate({
                    owner_report_emails: reportEmailsText
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                    report_also_to_manager: form.report_also_to_manager,
                    weekly_report_enabled: form.weekly_report_enabled,
                  })
                }
              >
                Save report settings
              </Button>
            </div>
          </Card>

          {/* 6. Team */}
          <Card id="team" variant="dark" className="space-y-5">
            <h2 className="font-display text-[20px] font-bold">Team & passwords</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input id="me-name" label="Your display name" value={myName} onChange={(e) => setMyName(e.target.value)} />
              <Input
                id="me-email"
                label="Your email"
                type="email"
                value={myEmail}
                onChange={(e) => setMyEmail(e.target.value)}
              />
            </div>
            <div className="flex justify-end">
              <Button variant="secondary" loading={saveProfileMutation.isPending} onClick={() => saveProfileMutation.mutate()}>
                Update my profile
              </Button>
            </div>

            <div className="border-t border-white/[0.08] pt-4 space-y-4">
              <h3 className="text-[15px] font-semibold">Change my password</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  id="cp-curr"
                  label="Current password"
                  type="password"
                  value={currPass}
                  onChange={(e) => setCurrPass(e.target.value)}
                />
                <Input
                  id="cp-new"
                  label="New password"
                  type="password"
                  placeholder="At least 8 characters"
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                />
              </div>
              <div className="flex justify-end">
                <Button
                  variant="primary"
                  disabled={!currPass || newPass.length < 8}
                  loading={changePassMutation.isPending}
                  onClick={() => changePassMutation.mutate()}
                >
                  Change password
                </Button>
              </div>
            </div>

            <div className="border-t border-white/[0.08] pt-4 space-y-3">
              <h3 className="text-[15px] font-semibold">Team accounts</h3>
              {data.team.map((member) => (
                <div
                  key={member.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#1A1A1A] p-4"
                >
                  <div className="flex items-center gap-3">
                    <Avatar name={member.full_name} size={40} />
                    <div>
                      <p className="text-[15px] font-medium text-[#F4F4F0]">
                        {member.full_name} <span className="text-[13px] text-[#A8A8A2]">({member.username})</span>
                      </p>
                      <p className="text-[13px] text-[#A8A8A2]">
                        {member.email || 'No email'} ·{' '}
                        {member.last_login_at ? `Last login ${formatPKDateTime(member.last_login_at)}` : 'Never signed in'}
                      </p>
                    </div>
                  </div>
                  {member.id !== user.id ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={resetOtherPassMutation.isPending}
                      onClick={() => resetOtherPassMutation.mutate(member.id)}
                      icon={<Key size={16} />}
                    >
                      Reset password
                    </Button>
                  ) : (
                    <span className="text-[13px] text-[#E6FF3F]">You</span>
                  )}
                </div>
              ))}
            </div>
          </Card>

          {/* 7. Data */}
          <Card id="data" variant="dark" className="space-y-4">
            <h2 className="font-display text-[20px] font-bold">Data & backup</h2>
            <div className="flex flex-wrap items-center gap-3">
              <a href="/api/settings/backup.zip" download>
                <Button variant="primary" size="md" icon={<DownloadSimple size={18} />}>
                  Download full backup ZIP
                </Button>
              </a>
              <Button
                variant="danger"
                size="md"
                onClick={() => setRemoveTestOpen(true)}
                icon={<Trash size={18} />}
              >
                Remove test members
              </Button>
            </div>
          </Card>

          {/* 8. Security */}
          <Card id="security" variant="dark" className="space-y-4">
            <h2 className="font-display text-[20px] font-bold">Security</h2>
            <p className="text-[14px] text-[#A8A8A2]">
              If someone left a phone or browser signed in, sign out all other sessions immediately.
            </p>
            <Button
              variant="secondary"
              size="md"
              loading={signOutOthersMutation.isPending}
              onClick={() => signOutOthersMutation.mutate()}
              icon={<SignOut size={18} />}
            >
              Sign out all other devices
            </Button>
          </Card>

          {/* 9. Appearance */}
          <Card id="appearance" variant="dark" className="space-y-2">
            <h2 className="font-display text-[20px] font-bold mb-2">Appearance</h2>
            <Switch
              id="pref-cursor"
              label="Custom desktop cursor"
              description="Subtle magnetic dot pointer on mouse screens."
              checked={uiPrefs.customCursor}
              onChange={(v) => {
                const next = writeUIPrefs({ customCursor: v });
                setUiPrefs(next);
              }}
            />
            <Switch
              id="pref-motion"
              label="Reduce motion"
              description="Turns off smooth scrolling and page animations."
              checked={uiPrefs.reduceMotion}
              onChange={(v) => {
                const next = writeUIPrefs({ reduceMotion: v });
                setUiPrefs(next);
              }}
            />
          </Card>

          {/* 10. About */}
          <Card id="about" variant="dark" className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-[18px] font-bold">Fitness Freaks Portal</h2>
              <p className="text-[14px] text-[#A8A8A2]">Boys Section · DHA EME Sector, Lahore</p>
            </div>
            <div className="text-right font-num text-[14px] text-[#A8A8A2]">
              <div>v{data.appVersion}</div>
              <div>{data.buildDate}</div>
            </div>
          </Card>
        </div>
      </div>

      {/* Temp password modal */}
      <Dialog
        open={Boolean(tempPasswordModal)}
        onClose={() => setTempPasswordModal(null)}
        title="Temporary password created"
      >
        {tempPasswordModal ? (
          <div className="space-y-4">
            <p className="text-[14px] text-[#A8A8A2]">
              Give this one-time password to <strong>{tempPasswordModal.userName}</strong>. It is shown only once and will ask them to set a new password on sign-in.
            </p>
            <div className="rounded-2xl bg-[#1A1A1A] border border-[#E6FF3F]/40 p-4 text-center font-num text-[22px] font-semibold tracking-wider text-[#E6FF3F]">
              {tempPasswordModal.temporaryPassword}
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  navigator.clipboard?.writeText(tempPasswordModal.temporaryPassword);
                  showToast({ message: 'Copied.' });
                }}
              >
                Copy
              </Button>
              <Button variant="primary" onClick={() => setTempPasswordModal(null)}>
                Done
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* Remove test members modal */}
      <Dialog open={removeTestOpen} onClose={() => setRemoveTestOpen(false)} title="Remove test members">
        <div className="space-y-4">
          <p className="text-[14px] text-[#A8A8A2]">
            This permanently deletes all members marked as test data (including their payments and messages). Type{' '}
            <strong className="text-[#F4F4F0]">REMOVE</strong> to confirm.
          </p>
          <Input
            id="confirm-remove-test"
            value={removeConfirm}
            onChange={(e) => setRemoveConfirm(e.target.value)}
            placeholder="Type REMOVE"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setRemoveTestOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={removeConfirm !== 'REMOVE'}
              loading={removeTestMutation.isPending}
              onClick={() => removeTestMutation.mutate()}
            >
              Remove test members
            </Button>
          </div>
        </div>
      </Dialog>

      <EmailPreviewDialog preview={emailPreview} onClose={() => setEmailPreview(null)} />
    </div>
  );
};
