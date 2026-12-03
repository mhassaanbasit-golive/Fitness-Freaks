import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { formatPKDateTime } from '../lib/format';
import { usePortal } from '../components/PortalContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input, Switch, Textarea } from '../components/ui/Controls';
import { DatePicker } from '../components/ui/DatePicker';
import { useToast } from '../components/ui/Toast';
import { NotFoundPage } from './NotFoundPage';

interface DevStateResponse {
  settings: {
    dev_date_override: string | null;
    feature_attendance: boolean;
    device_lock_enabled: boolean;
    device_lock_grace_days: number;
    device_api_key_hash: string | null;
    [key: string]: unknown;
  };
  jobRuns: Array<{
    id: string;
    job: string;
    run_date: string;
    trigger: string;
    status: string;
    planned: number;
    sent: number;
    failed: number;
    finished_at: string | null;
  }>;
  unmatchedPunches: Array<{ device_user_id: string; punch_count: number; last_punch: string }>;
  members: Array<{ id: string; member_code: string; full_name: string; device_user_id: string | null }>;
}

export const DevConsolePage: React.FC = () => {
  const { todayStr } = usePortal();
  const qc = useQueryClient();
  const { showToast } = useToast();

  const [passcode, setPasscode] = useState('');
  const [travelDate, setTravelDate] = useState(todayStr);
  const [generatedApiKey, setGeneratedApiKey] = useState<string | null>(null);
  const [linkMemberMap, setLinkMemberMap] = useState<Record<string, string>>({});
  const [punchesCsv, setPunchesCsv] = useState('101,2026-12-02T09:15:00+05:00');
  const [dangerConfirm, setDangerConfirm] = useState('');
  const [dangerPasscode, setDangerPasscode] = useState('');

  const { data: statusData, isLoading: statusLoading, isError: statusNotFound } = useQuery({
    queryKey: ['dev', 'status'],
    queryFn: () => apiFetch<{ unlocked: boolean }>('/api/dev/status'),
    retry: false,
  });

  const unlocked = Boolean(statusData?.unlocked);

  const { data: stateData, refetch: refetchState } = useQuery({
    queryKey: ['dev', 'state'],
    queryFn: () => apiFetch<DevStateResponse>('/api/dev/state'),
    enabled: unlocked,
  });

  const invalidateAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['dev'] }),
      qc.invalidateQueries({ queryKey: ['today'] }),
      qc.invalidateQueries({ queryKey: ['members'] }),
      qc.invalidateQueries({ queryKey: ['messages'] }),
      qc.invalidateQueries({ queryKey: ['settings'] }),
    ]);
  };

  const unlockMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/dev/unlock', {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      }),
    onSuccess: async () => {
      setPasscode('');
      await qc.invalidateQueries({ queryKey: ['dev'] });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const timeTravelMutation = useMutation({
    mutationFn: (date: string | null) =>
      apiFetch('/api/dev/time-travel', { method: 'POST', body: JSON.stringify({ date }) }),
    onSuccess: async () => {
      await invalidateAll();
      showToast({ message: 'Date override updated.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const runDailyMutation = useMutation({
    mutationFn: () => apiFetch('/api/dev/run-daily', { method: 'POST' }),
    onSuccess: async () => {
      await invalidateAll();
      showToast({ message: 'Daily job executed.', tone: 'success' });
    },
  });

  const runWeeklyMutation = useMutation({
    mutationFn: () => apiFetch('/api/dev/run-weekly', { method: 'POST' }),
    onSuccess: async () => {
      await invalidateAll();
      showToast({ message: 'Weekly report generated.', tone: 'success' });
    },
  });

  const deviceSettingsMutation = useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      apiFetch('/api/dev/device-settings', { method: 'POST', body: JSON.stringify(patch) }),
    onSuccess: async () => {
      await invalidateAll();
      showToast({ message: 'Device settings updated.', tone: 'success' });
    },
  });

  const generateKeyMutation = useMutation({
    mutationFn: () => apiFetch<{ apiKey: string }>('/api/dev/device-key', { method: 'POST' }),
    onSuccess: async (res) => {
      setGeneratedApiKey(res.apiKey);
      await refetchState();
    },
  });

  const linkMutation = useMutation({
    mutationFn: ({ deviceUserId, memberId }: { deviceUserId: string; memberId: string }) =>
      apiFetch('/api/dev/device-link', {
        method: 'POST',
        body: JSON.stringify({ device_user_id: deviceUserId, member_id: memberId }),
      }),
    onSuccess: async () => {
      await invalidateAll();
      showToast({ message: 'Linked device user.', tone: 'success' });
    },
  });

  const importPunchesMutation = useMutation({
    mutationFn: () => {
      const punches = punchesCsv
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => {
          const [device_user_id, timestamp] = l.split(',').map((s) => s.trim());
          return { device_user_id, timestamp };
        });
      return apiFetch<{ inserted: number; matched: number; unmatched: number }>('/api/dev/device-import', {
        method: 'POST',
        body: JSON.stringify({ punches }),
      });
    },
    onSuccess: async (res) => {
      await invalidateAll();
      showToast({ message: `Imported ${res.inserted} punches (${res.unmatched} unmatched).`, tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const resetMessagesMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/dev/reset-messages', {
        method: 'POST',
        body: JSON.stringify({ confirm: dangerConfirm, passcode: dangerPasscode }),
      }),
    onSuccess: async () => {
      setDangerConfirm('');
      setDangerPasscode('');
      await invalidateAll();
      showToast({ message: 'Messages reset.' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const resetAllMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/dev/reset-all', {
        method: 'POST',
        body: JSON.stringify({ confirm: dangerConfirm, passcode: dangerPasscode }),
      }),
    onSuccess: async () => {
      setDangerConfirm('');
      setDangerPasscode('');
      await invalidateAll();
      showToast({ message: 'Database reset and re-seeded.', tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  if (statusLoading) {
    return <div className="p-8 text-[#A8A8A2]">Checking developer console...</div>;
  }

  if (statusNotFound) {
    return <NotFoundPage />;
  }

  if (!unlocked) {
    return (
      <div className="max-w-[420px] mx-auto py-12">
        <Card variant="dark" className="space-y-4">
          <h1 className="font-display text-[22px] font-bold">Developer Console</h1>
          <p className="text-[14px] text-[#A8A8A2]">Enter the developer passcode to unlock diagnostics and tools.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              unlockMutation.mutate();
            }}
            className="space-y-4"
          >
            <Input
              id="dev-pass"
              type="password"
              label="Passcode"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              required
            />
            <Button type="submit" variant="primary" loading={unlockMutation.isPending} className="w-full">
              Unlock
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-[1040px] mx-auto">
      <div>
        <h1 className="font-display text-[28px] font-bold">Developer Console</h1>
        <p className="text-[14px] text-[#A8A8A2]">Time travel, job runners, biometric switch, and diagnostics</p>
      </div>

      {/* 1. Time Travel */}
      <Card variant="dark" className="space-y-4">
        <h2 className="font-display text-[18px] font-bold">1. Time travel (test members only)</h2>
        <p className="text-[14px] text-[#A8A8A2]">
          Active override: <strong className="text-[#E6FF3F]">{stateData?.settings.dev_date_override ?? 'Real time'}</strong>.
          When active, automated reminders only queue for seeded test members.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-56">
            <DatePicker id="dev-tt" label="Simulated today" value={travelDate} onChange={setTravelDate} />
          </div>
          <Button variant="primary" onClick={() => timeTravelMutation.mutate(travelDate)}>
            Set date
          </Button>
          <Button variant="secondary" onClick={() => timeTravelMutation.mutate(null)}>
            Return to real time
          </Button>
        </div>
      </Card>

      {/* 2. Job Runs */}
      <Card variant="dark" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-[18px] font-bold">2. Scheduled job runs</h2>
          <div className="flex gap-2">
            <Button variant="primary" size="sm" loading={runDailyMutation.isPending} onClick={() => runDailyMutation.mutate()}>
              Run daily job now
            </Button>
            <Button variant="secondary" size="sm" loading={runWeeklyMutation.isPending} onClick={() => runWeeklyMutation.mutate()}>
              Run weekly report now
            </Button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-white/[0.08] text-[#A8A8A2]">
              <tr>
                <th className="py-2 pr-3">Job</th>
                <th className="py-2 px-3">Run date</th>
                <th className="py-2 px-3">Trigger</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3">Planned / Sent / Failed</th>
                <th className="py-2 pl-3">Finished</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {(stateData?.jobRuns ?? []).map((j) => (
                <tr key={j.id}>
                  <td className="py-2 pr-3 capitalize">{j.job}</td>
                  <td className="py-2 px-3 font-num">{j.run_date}</td>
                  <td className="py-2 px-3 capitalize">{j.trigger}</td>
                  <td className="py-2 px-3 text-[#E6FF3F] capitalize">{j.status}</td>
                  <td className="py-2 px-3 font-num">{j.planned} / {j.sent} / {j.failed}</td>
                  <td className="py-2 pl-3 text-[#A8A8A2]">{formatPKDateTime(j.finished_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* 3 & 4. Biometric Device Layer */}
      <Card variant="dark" className="space-y-4">
        <h2 className="font-display text-[18px] font-bold">3 & 4. Biometric device feature & keys</h2>
        <Switch
          id="dev-feat-att"
          label="Enable Attendance & Biometric device layer"
          description="Shows Attendance page, member tab, and opens /api/device/* endpoints."
          checked={Boolean(stateData?.settings.feature_attendance)}
          onChange={(v) => deviceSettingsMutation.mutate({ feature_attendance: v })}
        />
        <Switch
          id="dev-lock"
          label="Lock overdue members on device sync"
          checked={Boolean(stateData?.settings.device_lock_enabled)}
          onChange={(v) => deviceSettingsMutation.mutate({ device_lock_enabled: v })}
        />

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Button variant="secondary" size="sm" onClick={() => generateKeyMutation.mutate()}>
            Generate new device API key
          </Button>
          {generatedApiKey ? (
            <code className="rounded-xl bg-[#1A1A1A] px-3 py-2 font-num text-[13px] text-[#E6FF3F]">
              {generatedApiKey}
            </code>
          ) : null}
        </div>

        {(stateData?.unmatchedPunches ?? []).length > 0 ? (
          <div className="space-y-2 pt-2">
            <h3 className="text-[14px] font-medium">Unmatched punch IDs</h3>
            {stateData!.unmatchedPunches.map((u) => (
              <div key={u.device_user_id} className="flex flex-wrap items-center gap-2 rounded-xl bg-[#1A1A1A] p-3">
                <span className="font-num text-[14px]">ID: {u.device_user_id} ({u.punch_count} punches)</span>
                <select
                  value={linkMemberMap[u.device_user_id] ?? ''}
                  onChange={(e) => setLinkMemberMap((m) => ({ ...m, [u.device_user_id]: e.target.value }))}
                  className="rounded-lg bg-[#121212] border border-white/10 px-3 py-1.5 text-[13px]"
                >
                  <option value="">Select member...</option>
                  {stateData!.members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name} ({m.member_code})
                    </option>
                  ))}
                </select>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!linkMemberMap[u.device_user_id]}
                  onClick={() =>
                    linkMutation.mutate({
                      deviceUserId: u.device_user_id,
                      memberId: linkMemberMap[u.device_user_id],
                    })
                  }
                >
                  Link
                </Button>
              </div>
            ))}
          </div>
        ) : null}

        <div className="space-y-2 pt-2">
          <Textarea
            id="dev-punch-csv"
            label="Import device punches CSV (device_user_id,timestamp per line)"
            rows={3}
            value={punchesCsv}
            onChange={(e) => setPunchesCsv(e.target.value)}
          />
          <Button variant="secondary" size="sm" onClick={() => importPunchesMutation.mutate()}>
            Import punches
          </Button>
        </div>
      </Card>

      {/* 5. Raw tools */}
      <Card variant="dark" className="space-y-4">
        <h2 className="font-display text-[18px] font-bold">5. Raw tools & settings</h2>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              await apiFetch('/api/dev/rerun-migrations', { method: 'POST' });
              showToast({ message: 'Migrations ran cleanly.', tone: 'success' });
            }}
          >
            Re-run migrations
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              const r = await apiFetch<{ sent: number }>('/api/dev/resend-failed-emails', { method: 'POST' });
              showToast({ message: `Resent ${r.sent} emails.` });
            }}
          >
            Resend failed emails
          </Button>
          <a href="/api/dev/export-json" download>
            <Button variant="secondary" size="sm">
              Download full database JSON
            </Button>
          </a>
        </div>
        <pre className="rounded-2xl bg-[#0A0A0A] border border-white/10 p-4 text-[12px] text-[#A8A8A2] overflow-x-auto max-h-60">
          {JSON.stringify(stateData?.settings ?? {}, null, 2)}
        </pre>
      </Card>

      {/* 6. Danger zone */}
      <Card variant="dark" className="border-[#FF3B1F]/40 space-y-4">
        <h2 className="font-display text-[18px] font-bold text-[#FF5A1F]">6. Danger zone</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            id="danger-confirm"
            label="Type RESET to confirm"
            value={dangerConfirm}
            onChange={(e) => setDangerConfirm(e.target.value)}
          />
          <Input
            id="danger-pass"
            label="Re-enter developer passcode"
            type="password"
            value={dangerPasscode}
            onChange={(e) => setDangerPasscode(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="danger"
            disabled={dangerConfirm !== 'RESET' || !dangerPasscode}
            onClick={() => resetMessagesMutation.mutate()}
          >
            Reset message history
          </Button>
          <Button
            variant="danger"
            disabled={dangerConfirm !== 'RESET' || !dangerPasscode}
            onClick={() => resetAllMutation.mutate()}
          >
            Reset database and reseed
          </Button>
        </div>
      </Card>
    </div>
  );
};
