import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { ArrowLeft, CheckCircle, DownloadSimple, UploadSimple } from '@phosphor-icons/react';
import { apiFetch } from '../lib/api';
import { formatHuman, formatRs } from '../lib/format';
import { usePortal } from '../components/PortalContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Switch } from '../components/ui/Controls';
import { DatePicker } from '../components/ui/DatePicker';
import { useToast } from '../components/ui/Toast';

type TargetField = 'full_name' | 'phone' | 'email' | 'join_date' | 'monthly_fee' | 'last_paid_on' | 'notes';

interface RawRow {
  [col: string]: string;
}

interface PreviewRow {
  rowIndex: number;
  full_name: string;
  phone: string;
  email: string;
  join_date: string;
  monthly_fee: number | string;
  last_paid_on: string;
  notes: string;
  excluded?: boolean;
  status: 'ok' | 'warning' | 'error' | 'excluded';
  errors: string[];
  warnings: string[];
  derivedPreview: 'paid' | 'due_soon' | 'overdue' | null;
}

const FIELD_LABELS: Array<{ key: TargetField; label: string; required?: boolean }> = [
  { key: 'full_name', label: 'Full name', required: true },
  { key: 'phone', label: 'Phone number', required: true },
  { key: 'email', label: 'Email' },
  { key: 'join_date', label: 'Join date' },
  { key: 'monthly_fee', label: 'Monthly fee' },
  { key: 'last_paid_on', label: 'Last paid on' },
  { key: 'notes', label: 'Notes' },
];

function guessMapping(headers: string[]): Record<TargetField, string> {
  const map: Record<TargetField, string> = {
    full_name: '',
    phone: '',
    email: '',
    join_date: '',
    monthly_fee: '',
    last_paid_on: '',
    notes: '',
  };
  for (const h of headers) {
    const low = h.toLowerCase();
    if (!map.full_name && (low.includes('name') || low.includes('member'))) map.full_name = h;
    else if (!map.phone && (low.includes('phone') || low.includes('mobile') || low.includes('cell') || low.includes('whatsapp'))) map.phone = h;
    else if (!map.email && low.includes('email')) map.email = h;
    else if (!map.join_date && (low.includes('join') || low.includes('start'))) map.join_date = h;
    else if (!map.monthly_fee && (low.includes('fee') || low.includes('amount'))) map.monthly_fee = h;
    else if (!map.last_paid_on && (low.includes('paid') || low.includes('last'))) map.last_paid_on = h;
    else if (!map.notes && low.includes('note')) map.notes = h;
  }
  return map;
}

export const ImportPage: React.FC = () => {
  const { todayStr } = usePortal();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<RawRow[]>([]);
  const [mapping, setMapping] = useState<Record<TargetField, string>>({
    full_name: '',
    phone: '',
    email: '',
    join_date: '',
    monthly_fee: '',
    last_paid_on: '',
    notes: '',
  });
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [counts, setCounts] = useState({ ready: 0, warnings: 0, errors: 0 });
  const [statusPreview, setStatusPreview] = useState({ paid: 0, due_soon: 0, overdue: 0 });
  const [messagesStartDate, setMessagesStartDate] = useState(todayStr);
  const [messagesEnabled, setMessagesEnabled] = useState(true);
  const [importedCount, setImportedCount] = useState(0);
  const [parseError, setParseError] = useState('');

  const downloadTemplate = () => {
    const csv = [
      'Full Name,Phone,Email,Join Date,Monthly Fee,Last Paid On,Notes',
      'Ali Raza,0300 1112233,ali@example.com,01/11/2026,5000,01/11/2026,Morning shift',
      'Usman Tariq,0321 4445566,,15-10-2026,5000,15-11-2026,',
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fitness-freaks-import-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError('');
    try {
      let cols: string[] = [];
      let rows: RawRow[] = [];

      if (file.name.toLowerCase().endsWith('.csv')) {
        const text = await file.text();
        const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
        cols = parsed.meta.fields ?? [];
        rows = parsed.data.map((r) => {
          const obj: RawRow = {};
          for (const k of cols) obj[k] = String(r[k] ?? '');
          return obj;
        });
      } else {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array', cellDates: false });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { raw: false, defval: '' });
        cols = json.length > 0 ? Object.keys(json[0]) : [];
        rows = json.map((r) => {
          const obj: RawRow = {};
          for (const k of cols) obj[k] = String(r[k] ?? '');
          return obj;
        });
      }

      if (cols.length === 0 || rows.length === 0) {
        setParseError('This file looks empty. Check that the first row has column headers.');
        return;
      }

      setHeaders(cols);
      setRawRows(rows.slice(0, 1000));
      setMapping(guessMapping(cols));
      setStep(2);
    } catch {
      setParseError('Could not read this file. Upload a .csv or .xlsx spreadsheet.');
    }
  };

  const previewMutation = useMutation({
    mutationFn: (rowsToCheck: Array<Partial<PreviewRow> & { rowIndex: number }>) =>
      apiFetch<{
        rows: PreviewRow[];
        counts: { ready: number; warnings: number; errors: number };
        statusPreview: { paid: number; due_soon: number; overdue: number };
      }>('/api/members/import/preview', {
        method: 'POST',
        body: JSON.stringify({ rows: rowsToCheck }),
      }),
    onSuccess: (res) => {
      setPreviewRows(res.rows);
      setCounts(res.counts);
      setStatusPreview(res.statusPreview);
      setStep(3);
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const runInitialPreview = () => {
    const mapped = rawRows.map((r, idx) => ({
      rowIndex: idx,
      full_name: mapping.full_name ? r[mapping.full_name] ?? '' : '',
      phone: mapping.phone ? r[mapping.phone] ?? '' : '',
      email: mapping.email ? r[mapping.email] ?? '' : '',
      join_date: mapping.join_date ? r[mapping.join_date] ?? '' : '',
      monthly_fee: mapping.monthly_fee ? r[mapping.monthly_fee] ?? '' : '',
      last_paid_on: mapping.last_paid_on ? r[mapping.last_paid_on] ?? '' : '',
      notes: mapping.notes ? r[mapping.notes] ?? '' : '',
      excluded: false,
    }));
    previewMutation.mutate(mapped);
  };

  const recheckEditedRows = () => {
    const payload = previewRows.map((r) => ({
      rowIndex: r.rowIndex,
      full_name: r.full_name,
      phone: r.phone,
      email: r.email,
      join_date: r.join_date,
      monthly_fee: r.monthly_fee,
      last_paid_on: r.last_paid_on,
      notes: r.notes,
      excluded: r.status === 'excluded' || r.excluded,
    }));
    previewMutation.mutate(payload);
  };

  const commitMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ imported: number }>('/api/members/import/commit', {
        method: 'POST',
        body: JSON.stringify({
          rows: previewRows
            .filter((r) => r.status !== 'excluded' && r.status !== 'error')
            .map((r) => ({
              rowIndex: r.rowIndex,
              full_name: r.full_name,
              phone: r.phone,
              email: r.email,
              join_date: r.join_date,
              monthly_fee: r.monthly_fee,
              last_paid_on: r.last_paid_on,
              notes: r.notes,
              excluded: false,
            })),
          messages_start_date: messagesStartDate,
          messages_enabled: messagesEnabled,
        }),
      }),
    onSuccess: async (res) => {
      setImportedCount(res.imported);
      setStep(5);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['members'] }),
        qc.invalidateQueries({ queryKey: ['today'] }),
      ]);
      showToast({ message: `Imported ${res.imported} members.`, tone: 'success' });
    },
    onError: (err: Error) => showToast({ message: err.message, tone: 'danger' }),
  });

  const updateRowCell = (idx: number, field: keyof PreviewRow, val: string | boolean) => {
    setPreviewRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        if (field === 'excluded') {
          return { ...r, excluded: Boolean(val), status: val ? 'excluded' : 'warning' };
        }
        return { ...r, [field]: val };
      })
    );
  };

  return (
    <div className="space-y-6 max-w-[1120px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link to="/members" className="inline-flex items-center gap-2 text-[14px] text-[#A8A8A2] hover:text-[#F4F4F0] mb-2">
            <ArrowLeft weight="light" size={16} />
            Back to Members
          </Link>
          <h1 className="font-display text-[28px] sm:text-[34px] font-bold">Import members</h1>
        </div>
        <div className="flex items-center gap-2 text-[13px] text-[#A8A8A2]">
          {['1. Upload', '2. Match columns', '3. Check', '4. Fee status', '5. Done'].map((label, idx) => (
            <span
              key={label}
              className={`rounded-full px-3 py-1 ${
                step === idx + 1 ? 'bg-[#E6FF3F] text-[#0E0E0E] font-medium' : 'bg-[#121212] text-[#A8A8A2]'
              }`}
            >
              {label}
            </span>
          ))}
        </div>
      </div>

      {/* Step 1: Upload */}
      {step === 1 ? (
        <Card variant="dark" className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-[20px] font-bold">Upload CSV or Excel file</h2>
              <p className="mt-1 text-[14px] text-[#A8A8A2]">
                Supports .csv and .xlsx files up to 1,000 rows. Historical dates like 02/12/2026 or 2 Dec 2026 work.
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={downloadTemplate} icon={<DownloadSimple size={16} />}>
              Download template CSV
            </Button>
          </div>

          <label className="flex flex-col items-center justify-center rounded-[24px] border-2 border-dashed border-white/15 bg-[#161615] py-14 px-6 cursor-pointer hover:border-[#E6FF3F]/60 transition-colors">
            <UploadSimple weight="light" size={36} className="text-[#E6FF3F]" />
            <span className="mt-3 text-[16px] font-medium text-[#F4F4F0]">Choose spreadsheet file</span>
            <span className="mt-1 text-[13px] text-[#A8A8A2]">.csv or .xlsx</span>
            <input type="file" accept=".csv,.xlsx,.xls" onChange={handleFile} className="hidden" />
          </label>

          {parseError ? <p className="text-[14px] text-[#FF3B1F]">{parseError}</p> : null}
        </Card>
      ) : null}

      {/* Step 2: Map Columns */}
      {step === 2 ? (
        <Card variant="dark" className="space-y-6">
          <div>
            <h2 className="font-display text-[20px] font-bold">Match your columns</h2>
            <p className="mt-1 text-[14px] text-[#A8A8A2]">
              Found {rawRows.length} rows. Confirm which column holds each field.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {FIELD_LABELS.map((f) => (
              <div key={f.key}>
                <label className="block text-[14px] text-[#A8A8A2] mb-1.5">
                  {f.label} {f.required ? <span className="text-[#FF5A1F]">*</span> : null}
                </label>
                <select
                  value={mapping[f.key]}
                  onChange={(e) => setMapping((m) => ({ ...m, [f.key]: e.target.value }))}
                  className="w-full min-h-[46px] rounded-[12px] bg-[#1A1A1A] border border-white/10 px-3.5 text-[15px] text-[#F4F4F0]"
                >
                  <option value="">— Not in file —</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex justify-between pt-2">
            <Button variant="ghost" onClick={() => setStep(1)}>
              Back
            </Button>
            <Button
              variant="primary"
              disabled={!mapping.full_name || !mapping.phone}
              loading={previewMutation.isPending}
              onClick={runInitialPreview}
            >
              Check rows
            </Button>
          </div>
        </Card>
      ) : null}

      {/* Step 3: Check */}
      {step === 3 ? (
        <Card variant="dark" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-[20px] font-bold">Review and fix issues</h2>
              <p className="mt-1 text-[14px] text-[#A8A8A2]">
                <span className="text-[#E6FF3F]">{counts.ready} ready</span> ·{' '}
                <span className="text-[#FF8A1F]">{counts.warnings} warnings</span> ·{' '}
                <span className="text-[#FF3B1F]">{counts.errors} errors</span>
              </p>
            </div>
            <Button variant="secondary" size="sm" loading={previewMutation.isPending} onClick={recheckEditedRows}>
              Re-check edits
            </Button>
          </div>

          <div className="overflow-x-auto max-h-[440px]">
            <table className="w-full text-left text-[14px]">
              <thead className="sticky top-0 bg-[#161615] text-[#A8A8A2] border-b border-white/[0.08]">
                <tr>
                  <th className="py-2.5 px-2">Skip</th>
                  <th className="py-2.5 px-2">Name</th>
                  <th className="py-2.5 px-2">Phone</th>
                  <th className="py-2.5 px-2">Email</th>
                  <th className="py-2.5 px-2">Join date</th>
                  <th className="py-2.5 px-2">Fee</th>
                  <th className="py-2.5 px-2">Last paid</th>
                  <th className="py-2.5 px-2">Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {previewRows.map((row, idx) => (
                  <tr key={row.rowIndex} className={row.status === 'excluded' ? 'opacity-40' : ''}>
                    <td className="py-2 px-2">
                      <input
                        type="checkbox"
                        checked={row.status === 'excluded'}
                        onChange={(e) => updateRowCell(idx, 'excluded', e.target.checked)}
                        className="h-4 w-4 accent-[#E6FF3F]"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        value={row.full_name}
                        onChange={(e) => updateRowCell(idx, 'full_name', e.target.value)}
                        className="w-36 rounded-lg bg-[#1A1A1A] border border-white/10 px-2.5 py-1.5 text-[#F4F4F0]"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        value={row.phone}
                        onChange={(e) => updateRowCell(idx, 'phone', e.target.value)}
                        className="w-36 rounded-lg bg-[#1A1A1A] border border-white/10 px-2.5 py-1.5 text-[#F4F4F0] font-num"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        value={row.email}
                        onChange={(e) => updateRowCell(idx, 'email', e.target.value)}
                        className="w-40 rounded-lg bg-[#1A1A1A] border border-white/10 px-2.5 py-1.5 text-[#F4F4F0]"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        value={row.join_date}
                        onChange={(e) => updateRowCell(idx, 'join_date', e.target.value)}
                        className="w-28 rounded-lg bg-[#1A1A1A] border border-white/10 px-2.5 py-1.5 text-[#F4F4F0] font-num"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        value={String(row.monthly_fee)}
                        onChange={(e) => updateRowCell(idx, 'monthly_fee', e.target.value)}
                        className="w-20 rounded-lg bg-[#1A1A1A] border border-white/10 px-2.5 py-1.5 text-[#F4F4F0] font-num"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        value={row.last_paid_on}
                        onChange={(e) => updateRowCell(idx, 'last_paid_on', e.target.value)}
                        className="w-28 rounded-lg bg-[#1A1A1A] border border-white/10 px-2.5 py-1.5 text-[#F4F4F0] font-num"
                      />
                    </td>
                    <td className="py-2 px-2 text-[13px]">
                      {row.errors.length > 0 ? (
                        <span className="text-[#FF3B1F]">{row.errors.join(', ')}</span>
                      ) : row.warnings.length > 0 ? (
                        <span className="text-[#FF8A1F]">{row.warnings.join(', ')}</span>
                      ) : row.status === 'excluded' ? (
                        <span className="text-[#6F6F6A]">Skipped</span>
                      ) : (
                        <span className="text-[#E6FF3F]">Ready</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-between pt-2">
            <Button variant="ghost" onClick={() => setStep(2)}>
              Back
            </Button>
            <Button variant="primary" disabled={counts.ready === 0} onClick={() => setStep(4)}>
              Continue with {counts.ready} members
            </Button>
          </div>
        </Card>
      ) : null}

      {/* Step 4: Fee status & messaging start */}
      {step === 4 ? (
        <Card variant="dark" className="space-y-6">
          <div>
            <h2 className="font-display text-[20px] font-bold">Fee standing & reminders</h2>
            <p className="mt-1 text-[14px] text-[#A8A8A2]">
              Historical months up to Last Paid On are marked paid as history (so today's revenue stays accurate).
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="rounded-2xl bg-[#1A1A1A] p-4">
              <p className="text-[13px] text-[#A8A8A2]">Up to date</p>
              <p className="mt-1 font-num text-[28px] font-semibold text-[#E6FF3F]">{statusPreview.paid}</p>
            </div>
            <div className="rounded-2xl bg-[#1A1A1A] p-4">
              <p className="text-[13px] text-[#A8A8A2]">Due soon</p>
              <p className="mt-1 font-num text-[28px] font-semibold text-[#F4F4F0]">{statusPreview.due_soon}</p>
            </div>
            <div className="rounded-2xl bg-[#1A1A1A] p-4">
              <p className="text-[13px] text-[#A8A8A2]">Overdue</p>
              <p className="mt-1 font-num text-[28px] font-semibold text-[#FF5A1F]">{statusPreview.overdue}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2">
            <DatePicker
              id="import-msg-start"
              label="Start sending messages from"
              value={messagesStartDate}
              onChange={setMessagesStartDate}
            />
            <div className="rounded-2xl bg-[#1A1A1A] px-4 py-2">
              <Switch
                id="import-msg-enabled"
                label="Turn on automated messages"
                description="Leave off to import silently first."
                checked={messagesEnabled}
                onChange={setMessagesEnabled}
              />
            </div>
          </div>

          <div className="flex justify-between pt-2">
            <Button variant="ghost" onClick={() => setStep(3)}>
              Back
            </Button>
            <Button variant="primary" size="lg" loading={commitMutation.isPending} onClick={() => commitMutation.mutate()}>
              Import {counts.ready} members
            </Button>
          </div>
        </Card>
      ) : null}

      {/* Step 5: Done */}
      {step === 5 ? (
        <Card variant="dark" className="py-12 text-center space-y-5">
          <CheckCircle weight="fill" size={52} className="mx-auto text-[#E6FF3F]" />
          <h2 className="font-display text-[28px] font-bold">
            {formatRs(0).replace('Rs 0', String(importedCount))} members imported
          </h2>
          <p className="text-[15px] text-[#A8A8A2]">
            Messages will follow your start date ({formatHuman(messagesStartDate)}).
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <Link to="/members">
              <Button variant="primary" size="lg">
                View members
              </Button>
            </Link>
            <Link to="/">
              <Button variant="secondary" size="lg">
                Back to Today
              </Button>
            </Link>
          </div>
        </Card>
      ) : null}
    </div>
  );
};
