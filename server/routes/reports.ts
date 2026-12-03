import { Router } from 'express';
import { db } from '../db/adapter.ts';
import { requireAuth } from '../middleware/auth.ts';
import { mostRecentSunday, today } from '../services/dates.ts';
import { getMemberEnrichedList } from '../services/fees.ts';
import {
  buildCsv,
  generateWeeklyReport,
  getMonthlySummary,
  resendWeeklyReport,
} from '../services/report.ts';

export const reportsRouter = Router();

reportsRouter.get('/', requireAuth, async (_req, res) => {
  const rows = await db.query<{
    id: string;
    kind: string;
    period_from: string;
    period_to: string;
    status: string;
    sent_to: string | null;
    sent_at: string | null;
    subject: string | null;
    summary_json: string | null;
    created_at: string;
  }>(
    `SELECT id, kind, period_from, period_to, status, sent_to, sent_at, subject, summary_json, created_at
     FROM reports ORDER BY period_to DESC LIMIT 52`
  );

  const reports = rows.map((r) => {
    let summary: unknown = null;
    if (r.summary_json) {
      try {
        summary = JSON.parse(r.summary_json);
      } catch {
        // ignore
      }
    }
    return { ...r, summary };
  });

  res.json({ ok: true, data: { reports } });
});

reportsRouter.get('/monthly', requireAuth, async (_req, res) => {
  const rows = await getMonthlySummary(today());
  res.json({ ok: true, data: { months: rows } });
});

reportsRouter.get('/:id', requireAuth, async (req, res) => {
  const row = await db.queryOne<{
    id: string;
    kind: string;
    period_from: string;
    period_to: string;
    status: string;
    sent_to: string | null;
    sent_at: string | null;
    subject: string | null;
    html: string | null;
    summary_json: string | null;
    created_at: string;
  }>(`SELECT * FROM reports WHERE id = ?`, [String(req.params.id)]);

  if (!row) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Report not found.' } });
    return;
  }

  res.json({
    ok: true,
    data: {
      report: {
        ...row,
        summary: row.summary_json ? JSON.parse(row.summary_json) : null,
      },
    },
  });
});

reportsRouter.post('/weekly/generate', requireAuth, async (req, res) => {
  const periodTo = mostRecentSunday(today());
  const out = await generateWeeklyReport({
    periodTo,
    trigger: 'manual',
    force: true,
    userId: req.user!.id,
    userName: req.user!.full_name,
  });
  res.json({ ok: true, data: out });
});

reportsRouter.post('/:id/send', requireAuth, async (req, res) => {
  const out = await resendWeeklyReport(String(req.params.id), req.user!.id, req.user!.full_name);
  if (!out.ok) {
    res.status(400).json({ ok: false, error: { code: 'SEND_FAILED', message: out.error || 'Could not send.' } });
    return;
  }
  res.json({ ok: true, data: { sent: true } });
});

reportsRouter.get('/:id/csv', requireAuth, async (req, res) => {
  const kind = req.query.kind === 'overdue' ? 'overdue' : 'payments';
  const row = await db.queryOne<{ period_from: string; period_to: string; csv: string | null }>(
    `SELECT period_from, period_to, csv FROM reports WHERE id = ?`,
    [String(req.params.id)]
  );
  if (!row || !row.csv) {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'CSV not found.' } });
    return;
  }
  const parsed = JSON.parse(row.csv) as { paymentsCsv?: string; overdueCsv?: string };
  const csv = kind === 'overdue' ? parsed.overdueCsv ?? '' : parsed.paymentsCsv ?? '';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${kind}-${row.period_to}.csv"`);
  res.send(csv);
});

export const exportsRouter = Router();

exportsRouter.get('/members.csv', requireAuth, async (_req, res) => {
  const list = await getMemberEnrichedList(today());
  const csv = buildCsv(
    ['Code', 'Name', 'Phone', 'Email', 'Join Date', 'Status', 'Derived Status', 'Days Late', 'Balance', 'Monthly Fee', 'Discount'],
    list.map((m) => [
      m.member_code,
      m.full_name,
      m.phone ?? '',
      m.email ?? '',
      m.join_date,
      m.status,
      m.derived.derivedStatus,
      m.derived.daysLate,
      m.derived.balance,
      m.monthly_fee,
      m.discount,
    ])
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="fitness-freaks-members-${today()}.csv"`);
  res.send(csv);
});

exportsRouter.get('/payments.csv', requireAuth, async (_req, res) => {
  const rows = await db.query<{
    paid_on: string;
    member_code: string;
    full_name: string;
    amount: number;
    method: string;
    recorded_by: string;
    note: string | null;
    voided: number;
    void_reason: string | null;
    is_historical: number;
  }>(
    `SELECT p.*, m.member_code, m.full_name FROM payments p LEFT JOIN members m ON m.id = p.member_id ORDER BY p.paid_on DESC`
  );
  const csv = buildCsv(
    ['Date', 'Code', 'Member', 'Amount', 'Method', 'Recorded By', 'Note', 'Voided', 'Void Reason', 'Historical'],
    rows.map((r) => [
      r.paid_on,
      r.member_code,
      r.full_name,
      r.amount,
      r.method,
      r.recorded_by,
      r.note ?? '',
      r.voided ? 'Yes' : 'No',
      r.void_reason ?? '',
      r.is_historical ? 'Yes' : 'No',
    ])
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="fitness-freaks-payments-${today()}.csv"`);
  res.send(csv);
});

exportsRouter.get('/messages.csv', requireAuth, async (_req, res) => {
  const rows = await db.query<{
    planned_for: string;
    member_code: string;
    full_name: string;
    type: string;
    channel: string;
    status: string;
    to_address: string | null;
    sent_at: string | null;
    sent_by: string | null;
    error: string | null;
  }>(
    `SELECT msg.*, m.member_code, m.full_name FROM messages msg LEFT JOIN members m ON m.id = msg.member_id ORDER BY msg.created_at DESC`
  );
  const csv = buildCsv(
    ['Planned For', 'Code', 'Member', 'Type', 'Channel', 'Status', 'To', 'Sent At', 'Sent By', 'Error'],
    rows.map((r) => [
      r.planned_for,
      r.member_code,
      r.full_name,
      r.type,
      r.channel,
      r.status,
      r.to_address ?? '',
      r.sent_at ?? '',
      r.sent_by ?? '',
      r.error ?? '',
    ])
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="fitness-freaks-messages-${today()}.csv"`);
  res.send(csv);
});
