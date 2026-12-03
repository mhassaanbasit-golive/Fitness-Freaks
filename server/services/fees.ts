import crypto from 'node:crypto';
import { db, type DbExecutor } from '../db/adapter.ts';
import {
  addDays,
  addMonthsClamped,
  dayOfMonth,
  diffDays,
  formatHuman,
  formatMonthName,
  formatShortDate,
  today,
  yearMonthOf,
} from './dates.ts';
import { logActivity } from './audit.ts';
import { getAllSettings } from './settings.ts';

export type MemberStoredStatus = 'active' | 'frozen' | 'inactive';
export type DerivedMemberStatus = 'overdue' | 'due_today' | 'due_soon' | 'paid' | 'frozen' | 'inactive';
export type PaymentMethod = 'cash' | 'easypaisa' | 'jazzcash' | 'bank' | 'other';

export interface MemberRow {
  id: string;
  member_code: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  photo_data: string | null;
  join_date: string;
  anchor_day: number;
  status: MemberStoredStatus;
  monthly_fee: number;
  discount: number;
  notes: string | null;
  is_test: number;
  messages_enabled: number;
  messages_start_date: string | null;
  promise_until: string | null;
  promise_note: string | null;
  frozen_from: string | null;
  inactive_since: string | null;
  device_user_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface FeeCycleRow {
  id: string;
  member_id: string;
  due_date: string;
  amount_due: number;
  amount_paid: number;
  status: 'open' | 'paid' | 'void';
  paid_on: string | null;
  created_at: string;
}

export interface PaymentRow {
  id: string;
  member_id: string;
  amount: number;
  method: PaymentMethod;
  paid_on: string;
  note: string | null;
  recorded_by: string;
  recorded_at: string;
  is_historical: number;
  voided: number;
  void_reason: string | null;
  voided_by: string | null;
  voided_at: string | null;
}

export interface DerivedMemberState {
  derivedStatus: DerivedMemberStatus;
  isPartial: boolean;
  daysLate: number;
  daysUntilNextDue: number | null;
  nextDueDate: string | null;
  nextDueAmount: number;
  balance: number;
  oldestUnpaidDueDate: string | null;
  subLabel: string;
}

export function formatRs(amount: number): string {
  const safe = Math.max(0, Math.round(amount));
  return `Rs ${safe.toLocaleString('en-US')}`;
}

export function formatCount(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function deriveMemberState(
  member: Pick<MemberRow, 'status' | 'monthly_fee' | 'discount'>,
  cycles: FeeCycleRow[],
  todayStr: string
): DerivedMemberState {
  const activeCycles = cycles
    .filter((c) => c.status !== 'void')
    .sort((a, b) => a.due_date.localeCompare(b.due_date));

  const openCycles = activeCycles.filter((c) => c.status === 'open');
  const oldestOpen = openCycles[0] ?? null;

  // Balance is sum of (amount_due - amount_paid) over unpaid cycles with due_date <= today (R11)
  const balanceDueNow = openCycles
    .filter((c) => c.due_date <= todayStr)
    .reduce((sum, c) => sum + Math.max(0, c.amount_due - c.amount_paid), 0);

  if (member.status === 'inactive') {
    return {
      derivedStatus: 'inactive',
      isPartial: Boolean(oldestOpen && oldestOpen.amount_paid > 0),
      daysLate: 0,
      daysUntilNextDue: null,
      nextDueDate: oldestOpen?.due_date ?? null,
      nextDueAmount: oldestOpen ? Math.max(0, oldestOpen.amount_due - oldestOpen.amount_paid) : 0,
      balance: balanceDueNow,
      oldestUnpaidDueDate: oldestOpen?.due_date ?? null,
      subLabel: 'Inactive',
    };
  }

  if (member.status === 'frozen') {
    return {
      derivedStatus: 'frozen',
      isPartial: Boolean(oldestOpen && oldestOpen.amount_paid > 0),
      daysLate: 0,
      daysUntilNextDue: null,
      nextDueDate: oldestOpen?.due_date ?? null,
      nextDueAmount: oldestOpen ? Math.max(0, oldestOpen.amount_due - oldestOpen.amount_paid) : 0,
      balance: balanceDueNow,
      oldestUnpaidDueDate: oldestOpen?.due_date ?? null,
      subLabel: 'Frozen',
    };
  }

  const isPartial = Boolean(oldestOpen && oldestOpen.amount_paid > 0);
  const netFee = Math.max(0, member.monthly_fee - member.discount);

  if (!oldestOpen) {
    return {
      derivedStatus: 'paid',
      isPartial: false,
      daysLate: 0,
      daysUntilNextDue: null,
      nextDueDate: null,
      nextDueAmount: netFee,
      balance: 0,
      oldestUnpaidDueDate: null,
      subLabel: 'Paid',
    };
  }

  const diffFromToday = diffDays(oldestOpen.due_date, todayStr);
  const remainingOnOldest = Math.max(0, oldestOpen.amount_due - oldestOpen.amount_paid);

  if (diffFromToday < 0) {
    const daysLate = -diffFromToday;
    return {
      derivedStatus: 'overdue',
      isPartial,
      daysLate,
      daysUntilNextDue: diffFromToday,
      nextDueDate: oldestOpen.due_date,
      nextDueAmount: remainingOnOldest,
      balance: balanceDueNow,
      oldestUnpaidDueDate: oldestOpen.due_date,
      subLabel: `${daysLate} ${daysLate === 1 ? 'day' : 'days'} late`,
    };
  }

  if (diffFromToday === 0) {
    return {
      derivedStatus: 'due_today',
      isPartial,
      daysLate: 0,
      daysUntilNextDue: 0,
      nextDueDate: oldestOpen.due_date,
      nextDueAmount: remainingOnOldest,
      balance: balanceDueNow,
      oldestUnpaidDueDate: oldestOpen.due_date,
      subLabel: 'Due today',
    };
  }

  const subLabel = `Due in ${diffFromToday} ${diffFromToday === 1 ? 'day' : 'days'}`;
  if (diffFromToday <= 3) {
    return {
      derivedStatus: 'due_soon',
      isPartial,
      daysLate: 0,
      daysUntilNextDue: diffFromToday,
      nextDueDate: oldestOpen.due_date,
      nextDueAmount: remainingOnOldest,
      balance: 0,
      oldestUnpaidDueDate: oldestOpen.due_date,
      subLabel,
    };
  }

  return {
    derivedStatus: 'paid',
    isPartial,
    daysLate: 0,
    daysUntilNextDue: diffFromToday,
    nextDueDate: oldestOpen.due_date,
    nextDueAmount: remainingOnOldest,
    balance: 0,
    oldestUnpaidDueDate: oldestOpen.due_date,
    subLabel,
  };
}

export function planFifoAllocation(
  openCycles: FeeCycleRow[],
  amount: number
): Array<{ cycleId: string; apply: number; closesCycle: boolean }> {
  const sorted = [...openCycles].sort((a, b) => a.due_date.localeCompare(b.due_date));
  let remaining = Math.max(0, Math.round(amount));
  const result: Array<{ cycleId: string; apply: number; closesCycle: boolean }> = [];

  for (let i = 0; i < sorted.length && remaining > 0; i++) {
    const cycle = sorted[i];
    const needed = Math.max(0, cycle.amount_due - cycle.amount_paid);
    if (needed === 0) continue;
    const isLast = i === sorted.length - 1;
    const apply = isLast ? remaining : Math.min(remaining, needed);
    result.push({
      cycleId: cycle.id,
      apply,
      closesCycle: cycle.amount_paid + apply >= cycle.amount_due,
    });
    remaining -= apply;
  }

  return result;
}

export async function ensureCycles(
  memberId: string,
  todayStr: string,
  executor?: DbExecutor
): Promise<FeeCycleRow[]> {
  const exec = executor ?? db;
  const member = await exec.queryOne<MemberRow>('SELECT * FROM members WHERE id = ?', [memberId]);
  if (!member) return [];

  const existing = await exec.query<FeeCycleRow>(
    `SELECT * FROM fee_cycles WHERE member_id = ? AND status != 'void' ORDER BY due_date ASC`,
    [memberId]
  );

  if (member.status !== 'active') {
    return existing;
  }

  const netFee = Math.max(0, member.monthly_fee - member.discount);
  const nowIso = new Date().toISOString();

  if (existing.length === 0) {
    const firstCycle: FeeCycleRow = {
      id: crypto.randomUUID(),
      member_id: member.id,
      due_date: member.join_date,
      amount_due: netFee,
      amount_paid: 0,
      status: netFee === 0 ? 'paid' : 'open',
      paid_on: netFee === 0 ? member.join_date : null,
      created_at: nowIso,
    };
    await exec.run(
      `INSERT INTO fee_cycles (id, member_id, due_date, amount_due, amount_paid, status, paid_on, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (member_id, due_date) DO NOTHING`,
      [
        firstCycle.id,
        firstCycle.member_id,
        firstCycle.due_date,
        firstCycle.amount_due,
        firstCycle.amount_paid,
        firstCycle.status,
        firstCycle.paid_on,
        firstCycle.created_at,
      ]
    );
    existing.push(firstCycle);
  }

  let last = existing[existing.length - 1];
  while (last.due_date <= todayStr) {
    const nextDue = addMonthsClamped(last.due_date, 1, member.anchor_day);
    // Carry forward any overpayment credit from the previous cycle
    const carryCredit = Math.max(0, last.amount_paid - last.amount_due);
    const appliedCarry = Math.min(carryCredit, netFee);
    const nextStatus: 'open' | 'paid' = appliedCarry >= netFee ? 'paid' : 'open';

    const nextCycle: FeeCycleRow = {
      id: crypto.randomUUID(),
      member_id: member.id,
      due_date: nextDue,
      amount_due: netFee,
      amount_paid: appliedCarry,
      status: nextStatus,
      paid_on: nextStatus === 'paid' ? last.paid_on ?? todayStr : null,
      created_at: nowIso,
    };

    await exec.run(
      `INSERT INTO fee_cycles (id, member_id, due_date, amount_due, amount_paid, status, paid_on, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (member_id, due_date) DO NOTHING`,
      [
        nextCycle.id,
        nextCycle.member_id,
        nextCycle.due_date,
        nextCycle.amount_due,
        nextCycle.amount_paid,
        nextCycle.status,
        nextCycle.paid_on,
        nextCycle.created_at,
      ]
    );

    if (carryCredit > 0) {
      await exec.run(`UPDATE fee_cycles SET amount_paid = ? WHERE id = ?`, [last.amount_due, last.id]);
    }

    existing.push(nextCycle);
    last = nextCycle;
  }

  return await exec.query<FeeCycleRow>(
    `SELECT * FROM fee_cycles WHERE member_id = ? AND status != 'void' ORDER BY due_date ASC`,
    [memberId]
  );
}

export async function ensureAllActiveCycles(todayStr: string, executor?: DbExecutor): Promise<void> {
  const exec = executor ?? db;
  const activeMembers = await exec.query<{ id: string }>(
    `SELECT id FROM members WHERE status = 'active'`
  );
  for (const m of activeMembers) {
    await ensureCycles(m.id, todayStr, exec);
  }
}

export async function nextMemberCode(executor: DbExecutor): Promise<string> {
  const rows = await executor.query<{ member_code: string }>('SELECT member_code FROM members');
  let maxNum = 0;
  for (const r of rows) {
    const match = r.member_code.match(/^FF-(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `FF-${String(maxNum + 1).padStart(4, '0')}`;
}

export async function recomputeCycleFromAllocations(
  cycleId: string,
  executor: DbExecutor
): Promise<void> {
  const cycle = await executor.queryOne<FeeCycleRow>('SELECT * FROM fee_cycles WHERE id = ?', [cycleId]);
  if (!cycle || cycle.status === 'void') return;

  const allocRows = await executor.query<{ amount: number; paid_on: string }>(
    `SELECT pa.amount, p.paid_on
     FROM payment_allocations pa
     JOIN payments p ON p.id = pa.payment_id
     WHERE pa.cycle_id = ? AND p.voided = 0
     ORDER BY p.paid_on ASC, p.recorded_at ASC`,
    [cycleId]
  );

  const totalPaid = allocRows.reduce((s, r) => s + Number(r.amount), 0);
  const lastPaidOn = allocRows.length > 0 ? allocRows[allocRows.length - 1].paid_on : null;
  const isPaid = totalPaid >= cycle.amount_due;

  await executor.run(
    `UPDATE fee_cycles SET amount_paid = ?, status = ?, paid_on = ? WHERE id = ?`,
    [totalPaid, isPaid ? 'paid' : 'open', isPaid ? lastPaidOn : null, cycleId]
  );
}

export interface RecordPaymentInput {
  memberId: string;
  amount: number;
  method: PaymentMethod;
  paidOn: string;
  note?: string | null;
  recordedByUserId: string;
  recordedByName: string;
  isHistorical?: boolean;
}

export interface RecordPaymentResult {
  payment: PaymentRow;
  member: MemberRow;
  nextDueDate: string | null;
  remainingBalance: number;
  isPartial: boolean;
  periodLabel: string;
  allocatedCycles: Array<{ cycleId: string; dueDate: string; amount: number }>;
}

export async function recordPayment(
  input: RecordPaymentInput,
  executor?: DbExecutor
): Promise<RecordPaymentResult> {
  const runInside = async (tx: DbExecutor): Promise<RecordPaymentResult> => {
    const todayStr = today();
    const member = await tx.queryOne<MemberRow>('SELECT * FROM members WHERE id = ?', [input.memberId]);
    if (!member) throw new Error('Member not found.');

    const cleanAmount = Math.round(input.amount);
    if (cleanAmount <= 0) throw new Error('Amount must be greater than zero.');

    await ensureCycles(member.id, todayStr, tx);

    let openCycles = await tx.query<FeeCycleRow>(
      `SELECT * FROM fee_cycles WHERE member_id = ? AND status = 'open' ORDER BY due_date ASC`,
      [member.id]
    );

    const paymentId = crypto.randomUUID();
    const nowIso = new Date().toISOString();

    const payment: PaymentRow = {
      id: paymentId,
      member_id: member.id,
      amount: cleanAmount,
      method: input.method,
      paid_on: input.paidOn,
      note: input.note?.trim() || null,
      recorded_by: input.recordedByName,
      recorded_at: nowIso,
      is_historical: input.isHistorical ? 1 : 0,
      voided: 0,
      void_reason: null,
      voided_by: null,
      voided_at: null,
    };

    await tx.run(
      `INSERT INTO payments (id, member_id, amount, method, paid_on, note, recorded_by, recorded_at, is_historical, voided)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [
        payment.id,
        payment.member_id,
        payment.amount,
        payment.method,
        payment.paid_on,
        payment.note,
        payment.recorded_by,
        payment.recorded_at,
        payment.is_historical,
      ]
    );

    // Allocate FIFO across open cycles; if money remains after closing the last open cycle,
    // create at most ONE next upcoming cycle and apply the rest there without creating further cycles (R5 / T7).
    let remaining = cleanAmount;
    const allocatedCycles: Array<{ cycleId: string; dueDate: string; amount: number }> = [];

    for (const cycle of openCycles) {
      if (remaining <= 0) break;
      const needed = Math.max(0, cycle.amount_due - cycle.amount_paid);
      if (needed <= 0) continue;

      const apply = Math.min(remaining, needed);
      await tx.run(
        `INSERT INTO payment_allocations (id, payment_id, cycle_id, amount) VALUES (?, ?, ?, ?)`,
        [crypto.randomUUID(), payment.id, cycle.id, apply]
      );
      await recomputeCycleFromAllocations(cycle.id, tx);
      allocatedCycles.push({ cycleId: cycle.id, dueDate: cycle.due_date, amount: apply });
      remaining -= apply;
    }

    if (remaining > 0) {
      // Find the latest non-void cycle to compute the single next upcoming cycle
      const allCycles = await tx.query<FeeCycleRow>(
        `SELECT * FROM fee_cycles WHERE member_id = ? AND status != 'void' ORDER BY due_date ASC`,
        [member.id]
      );
      const lastCycle = allCycles[allCycles.length - 1];
      const netFee = Math.max(0, member.monthly_fee - member.discount);
      let targetCycle: FeeCycleRow;

      if (!lastCycle) {
        const dueDate = input.paidOn;
        targetCycle = {
          id: crypto.randomUUID(),
          member_id: member.id,
          due_date: dueDate,
          amount_due: netFee,
          amount_paid: 0,
          status: 'open',
          paid_on: null,
          created_at: nowIso,
        };
        await tx.run(
          `INSERT INTO fee_cycles (id, member_id, due_date, amount_due, amount_paid, status, paid_on, created_at)
           VALUES (?, ?, ?, ?, 0, 'open', NULL, ?)`,
          [targetCycle.id, targetCycle.member_id, targetCycle.due_date, targetCycle.amount_due, targetCycle.created_at]
        );
      } else {
        const nextDue = addMonthsClamped(lastCycle.due_date, 1, member.anchor_day);
        const existingNext = await tx.queryOne<FeeCycleRow>(
          `SELECT * FROM fee_cycles WHERE member_id = ? AND due_date = ?`,
          [member.id, nextDue]
        );
        if (existingNext) {
          targetCycle = existingNext;
        } else {
          targetCycle = {
            id: crypto.randomUUID(),
            member_id: member.id,
            due_date: nextDue,
            amount_due: netFee,
            amount_paid: 0,
            status: 'open',
            paid_on: null,
            created_at: nowIso,
          };
          await tx.run(
            `INSERT INTO fee_cycles (id, member_id, due_date, amount_due, amount_paid, status, paid_on, created_at)
             VALUES (?, ?, ?, ?, 0, 'open', NULL, ?)`,
            [targetCycle.id, targetCycle.member_id, targetCycle.due_date, targetCycle.amount_due, targetCycle.created_at]
          );
        }
      }

      await tx.run(
        `INSERT INTO payment_allocations (id, payment_id, cycle_id, amount) VALUES (?, ?, ?, ?)`,
        [crypto.randomUUID(), payment.id, targetCycle.id, remaining]
      );
      await recomputeCycleFromAllocations(targetCycle.id, tx);
      allocatedCycles.push({ cycleId: targetCycle.id, dueDate: targetCycle.due_date, amount: remaining });
      remaining = 0;
    }

    // Ensure future cycle exists if active and all cycles <= today were paid
    const updatedCycles = await ensureCycles(member.id, todayStr, tx);
    const derived = deriveMemberState(member, updatedCycles, todayStr);

    // Clear promise_until if balance is now 0
    if (derived.balance === 0 && member.promise_until) {
      await tx.run(`UPDATE members SET promise_until = NULL, promise_note = NULL, updated_at = ? WHERE id = ?`, [
        nowIso,
        member.id,
      ]);
    }

    // Cancel stale queued/pending pre_due or overdue messages if no longer justified
    const hasOverdue = updatedCycles.some((c) => c.status === 'open' && c.due_date < todayStr);
    if (!hasOverdue) {
      await tx.run(
        `UPDATE messages SET status = 'cancelled', error = 'Fee paid'
         WHERE member_id = ? AND type = 'overdue' AND status IN ('queued', 'pending')`,
        [member.id]
      );
    }
    const openDueDates = new Set(updatedCycles.filter((c) => c.status === 'open').map((c) => c.id));
    const pendingPreDue = await tx.query<{ id: string; cycle_id: string | null }>(
      `SELECT id, cycle_id FROM messages WHERE member_id = ? AND type IN ('pre_due', 'due_today') AND status IN ('queued', 'pending')`,
      [member.id]
    );
    for (const msg of pendingPreDue) {
      if (!msg.cycle_id || !openDueDates.has(msg.cycle_id)) {
        await tx.run(`UPDATE messages SET status = 'cancelled', error = 'Fee paid' WHERE id = ?`, [msg.id]);
      }
    }

    // Compute next due date & period label
    const firstAllocatedDue = allocatedCycles[0]?.dueDate ?? todayStr;
    const periodLabel = formatMonthName(firstAllocatedDue);
    const nextOpenCycle = updatedCycles.find((c) => c.status === 'open');
    const lastUpdatedCycle = updatedCycles[updatedCycles.length - 1];
    const nextDueDate = nextOpenCycle
      ? nextOpenCycle.due_date
      : lastUpdatedCycle
        ? addMonthsClamped(lastUpdatedCycle.due_date, 1, member.anchor_day)
        : null;

    if (!input.isHistorical) {
      await logActivity(
        {
          userId: input.recordedByUserId,
          userName: input.recordedByName,
          action: 'payment_recorded',
          entityType: 'payment',
          entityId: payment.id,
          summary: `${input.recordedByName} marked ${member.full_name} paid: ${formatRs(cleanAmount)} ${input.method} for the ${formatShortDate(firstAllocatedDue)} fee.`,
          meta: { memberId: member.id, amount: cleanAmount, method: input.method, paidOn: input.paidOn },
        },
        tx
      );
    }

    return {
      payment,
      member,
      nextDueDate,
      remainingBalance: derived.balance,
      isPartial: derived.isPartial,
      periodLabel,
      allocatedCycles,
    };
  };

  if (executor) return runInside(executor);
  return db.tx(runInside);
}

export async function voidPayment(
  params: { paymentId: string; reason: string; userId: string; userName: string },
  executor?: DbExecutor
): Promise<void> {
  const runInside = async (tx: DbExecutor) => {
    const cleanReason = params.reason.trim();
    if (cleanReason.length < 5) {
      throw new Error('Please write a reason of at least 5 characters.');
    }

    const payment = await tx.queryOne<PaymentRow>('SELECT * FROM payments WHERE id = ?', [params.paymentId]);
    if (!payment) throw new Error('Payment not found.');
    if (payment.voided === 1) throw new Error('This payment is already voided.');

    const member = await tx.queryOne<MemberRow>('SELECT * FROM members WHERE id = ?', [payment.member_id]);
    const nowIso = new Date().toISOString();

    await tx.run(
      `UPDATE payments SET voided = 1, void_reason = ?, voided_by = ?, voided_at = ? WHERE id = ?`,
      [cleanReason, params.userName, nowIso, payment.id]
    );

    const allocs = await tx.query<{ cycle_id: string }>(
      'SELECT DISTINCT cycle_id FROM payment_allocations WHERE payment_id = ?',
      [payment.id]
    );
    for (const a of allocs) {
      await recomputeCycleFromAllocations(a.cycle_id, tx);
    }

    if (member && member.status === 'active') {
      await ensureCycles(member.id, today(), tx);
    }

    await logActivity(
      {
        userId: params.userId,
        userName: params.userName,
        action: 'payment_voided',
        entityType: 'payment',
        entityId: payment.id,
        summary: `${params.userName} voided ${formatRs(payment.amount)} payment for ${member?.full_name ?? 'member'}: ${cleanReason}`,
        meta: { memberId: payment.member_id, amount: payment.amount, reason: cleanReason },
      },
      tx
    );
  };

  if (executor) return runInside(executor);
  return db.tx(runInside);
}

export async function freezeMember(
  params: { memberId: string; startDate: string; userId: string; userName: string },
  executor?: DbExecutor
): Promise<void> {
  const runInside = async (tx: DbExecutor) => {
    const member = await tx.queryOne<MemberRow>('SELECT * FROM members WHERE id = ?', [params.memberId]);
    if (!member) throw new Error('Member not found.');
    if (member.status === 'frozen') throw new Error('Member is already frozen.');

    const nowIso = new Date().toISOString();
    await tx.run(
      `UPDATE members SET status = 'frozen', frozen_from = ?, updated_at = ? WHERE id = ?`,
      [params.startDate, nowIso, member.id]
    );
    await tx.run(
      `UPDATE messages SET status = 'cancelled', error = 'Member frozen'
       WHERE member_id = ? AND status IN ('queued', 'pending')`,
      [member.id]
    );
    await logActivity(
      {
        userId: params.userId,
        userName: params.userName,
        action: 'member_frozen',
        entityType: 'member',
        entityId: member.id,
        summary: `${params.userName} froze ${member.full_name} starting ${formatHuman(params.startDate)}.`,
      },
      tx
    );
  };

  if (executor) return runInside(executor);
  return db.tx(runInside);
}

export async function unfreezeMember(
  params: { memberId: string; unfreezeDate: string; userId: string; userName: string },
  executor?: DbExecutor
): Promise<{ newNextDueDate: string | null; frozenDays: number }> {
  const runInside = async (tx: DbExecutor) => {
    const member = await tx.queryOne<MemberRow>('SELECT * FROM members WHERE id = ?', [params.memberId]);
    if (!member) throw new Error('Member not found.');
    if (member.status !== 'frozen') throw new Error('Member is not frozen.');

    const frozenFrom = member.frozen_from ?? params.unfreezeDate;
    const frozenDays = Math.max(0, diffDays(params.unfreezeDate, frozenFrom));
    const nowIso = new Date().toISOString();

    // Find next unpaid future cycle (or open cycle >= frozenFrom)
    const openCycles = await tx.query<FeeCycleRow>(
      `SELECT * FROM fee_cycles WHERE member_id = ? AND status = 'open' ORDER BY due_date ASC`,
      [member.id]
    );
    const futureOpen = openCycles.find((c) => c.due_date >= frozenFrom && c.amount_paid === 0) ?? openCycles[openCycles.length - 1];

    let newNextDueDate: string | null = null;
    let newAnchorDay = member.anchor_day;

    if (futureOpen && frozenDays > 0) {
      const shiftedDue = addDays(futureOpen.due_date, frozenDays);
      newNextDueDate = shiftedDue;
      newAnchorDay = dayOfMonth(shiftedDue);
      await tx.run(`UPDATE fee_cycles SET due_date = ? WHERE id = ?`, [shiftedDue, futureOpen.id]);
    } else if (futureOpen) {
      newNextDueDate = futureOpen.due_date;
      newAnchorDay = dayOfMonth(futureOpen.due_date);
    }

    await tx.run(
      `UPDATE members SET status = 'active', frozen_from = NULL, anchor_day = ?, updated_at = ? WHERE id = ?`,
      [newAnchorDay, nowIso, member.id]
    );

    await ensureCycles(member.id, params.unfreezeDate, tx);

    await logActivity(
      {
        userId: params.userId,
        userName: params.userName,
        action: 'member_unfrozen',
        entityType: 'member',
        entityId: member.id,
        summary: `${params.userName} unfroze ${member.full_name} after ${frozenDays} days${newNextDueDate ? `; next due ${formatHuman(newNextDueDate)}` : ''}.`,
      },
      tx
    );

    return { newNextDueDate, frozenDays };
  };

  if (executor) return runInside(executor);
  return db.tx(runInside);
}

export async function makeInactiveMember(
  params: { memberId: string; userId: string; userName: string },
  executor?: DbExecutor
): Promise<void> {
  const runInside = async (tx: DbExecutor) => {
    const member = await tx.queryOne<MemberRow>('SELECT * FROM members WHERE id = ?', [params.memberId]);
    if (!member) throw new Error('Member not found.');
    const todayStr = today();
    const nowIso = new Date().toISOString();

    await tx.run(
      `UPDATE members SET status = 'inactive', inactive_since = ?, frozen_from = NULL, updated_at = ? WHERE id = ?`,
      [todayStr, nowIso, member.id]
    );
    await tx.run(
      `UPDATE messages SET status = 'cancelled', error = 'Member inactive'
       WHERE member_id = ? AND status IN ('queued', 'pending')`,
      [member.id]
    );
    await logActivity(
      {
        userId: params.userId,
        userName: params.userName,
        action: 'member_inactive',
        entityType: 'member',
        entityId: member.id,
        summary: `${params.userName} marked ${member.full_name} inactive.`,
      },
      tx
    );
  };

  if (executor) return runInside(executor);
  return db.tx(runInside);
}

export async function reactivateMember(
  params: { memberId: string; nextDueDate: string; userId: string; userName: string },
  executor?: DbExecutor
): Promise<void> {
  const runInside = async (tx: DbExecutor) => {
    const member = await tx.queryOne<MemberRow>('SELECT * FROM members WHERE id = ?', [params.memberId]);
    if (!member) throw new Error('Member not found.');
    const nowIso = new Date().toISOString();
    const newAnchor = dayOfMonth(params.nextDueDate);
    const netFee = Math.max(0, member.monthly_fee - member.discount);

    await tx.run(
      `UPDATE members SET status = 'active', inactive_since = NULL, frozen_from = NULL, anchor_day = ?, updated_at = ? WHERE id = ?`,
      [newAnchor, nowIso, member.id]
    );

    await tx.run(
      `INSERT INTO fee_cycles (id, member_id, due_date, amount_due, amount_paid, status, paid_on, created_at)
       VALUES (?, ?, ?, ?, 0, 'open', NULL, ?)
       ON CONFLICT (member_id, due_date) DO UPDATE SET status = 'open', amount_due = excluded.amount_due`,
      [crypto.randomUUID(), member.id, params.nextDueDate, netFee, nowIso]
    );

    await ensureCycles(member.id, today(), tx);

    await logActivity(
      {
        userId: params.userId,
        userName: params.userName,
        action: 'member_reactivated',
        entityType: 'member',
        entityId: member.id,
        summary: `${params.userName} reactivated ${member.full_name} with next due ${formatHuman(params.nextDueDate)}.`,
      },
      tx
    );
  };

  if (executor) return runInside(executor);
  return db.tx(runInside);
}

export interface MemberMessageStats {
  totalSent: number;
  sentLast30Days: number;
  lastMessageDate: string | null;
}

export async function getMemberEnrichedList(todayStr: string, executor?: DbExecutor) {
  const exec = executor ?? db;
  await ensureAllActiveCycles(todayStr, exec);

  const [members, cycles, msgStatsRows] = await Promise.all([
    exec.query<MemberRow>('SELECT * FROM members ORDER BY full_name ASC'),
    exec.query<FeeCycleRow>(`SELECT * FROM fee_cycles WHERE status != 'void' ORDER BY due_date ASC`),
    exec.query<{ member_id: string; total_sent: number | string; sent_30: number | string; last_date: string | null }>(
      `SELECT member_id,
              COUNT(*) AS total_sent,
              SUM(CASE WHEN planned_for >= ? THEN 1 ELSE 0 END) AS sent_30,
              MAX(planned_for) AS last_date
       FROM messages
       WHERE status = 'sent'
       GROUP BY member_id`,
      [addDays(todayStr, -30)]
    ),
  ]);

  const cyclesByMember = new Map<string, FeeCycleRow[]>();
  for (const c of cycles) {
    const arr = cyclesByMember.get(c.member_id) ?? [];
    arr.push(c);
    cyclesByMember.set(c.member_id, arr);
  }

  const msgMap = new Map<string, MemberMessageStats>();
  for (const r of msgStatsRows) {
    msgMap.set(r.member_id, {
      totalSent: Number(r.total_sent ?? 0),
      sentLast30Days: Number(r.sent_30 ?? 0),
      lastMessageDate: r.last_date ?? null,
    });
  }

  return members.map((m) => {
    const memberCycles = cyclesByMember.get(m.id) ?? [];
    const derived = deriveMemberState(m, memberCycles, todayStr);
    const msgStats = msgMap.get(m.id) ?? { totalSent: 0, sentLast30Days: 0, lastMessageDate: null };
    return {
      ...m,
      has_photo: Boolean(m.photo_data),
      photo_data: undefined,
      derived,
      msgStats,
      cycles: memberCycles,
    };
  });
}

export async function getDashboardData(todayStr: string, executor?: DbExecutor) {
  const exec = executor ?? db;
  const settings = await getAllSettings(exec);
  const enriched = await getMemberEnrichedList(todayStr, exec);

  const thisMonthPrefix = yearMonthOf(todayStr);
  const prevMonthDate = addMonthsClamped(todayStr, -1, 1);
  const lastMonthPrefix = yearMonthOf(prevMonthDate);

  const [
    allPayments,
    whatsappPendingRows,
    emailStatsRows,
    whatsappTodayRows,
    todayCloseRow,
    recentCloses,
    lastDailyRun,
    lastWeeklyReport,
    recentActivity,
  ] = await Promise.all([
    exec.query<PaymentRow>(
      `SELECT * FROM payments WHERE voided = 0 AND is_historical = 0 ORDER BY paid_on DESC, recorded_at DESC`
    ),
    exec.query<{ id: string }>(
      `SELECT id FROM messages WHERE channel = 'whatsapp' AND status = 'pending'`
    ),
    exec.query<{ status: string; cnt: number | string }>(
      `SELECT status, COUNT(*) AS cnt FROM messages WHERE channel = 'email' AND planned_for = ? GROUP BY status`,
      [todayStr]
    ),
    exec.query<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM messages WHERE channel = 'whatsapp' AND status = 'sent' AND planned_for = ?`,
      [todayStr]
    ),
    exec.queryOne<{ id: string; closed_by: string; closed_at: string; collected_amount: number }>(
      `SELECT id, closed_by, closed_at, collected_amount FROM daily_closes WHERE close_date = ?`,
      [todayStr]
    ),
    exec.query<{ close_date: string }>(
      `SELECT close_date FROM daily_closes WHERE close_date >= ?`,
      [addDays(todayStr, -14)]
    ),
    exec.queryOne<{ status: string; run_date: string; finished_at: string | null; sent: number; failed: number; planned: number }>(
      `SELECT status, run_date, finished_at, sent, failed, planned FROM job_runs WHERE job = 'daily' ORDER BY run_date DESC LIMIT 1`
    ),
    exec.queryOne<{ id: string; period_to: string; status: string; sent_at: string | null }>(
      `SELECT id, period_to, status, sent_at FROM reports WHERE kind = 'weekly' ORDER BY period_to DESC LIMIT 1`
    ),
    exec.query<{ id: string; user_name: string | null; action: string; summary: string; created_at: string }>(
      `SELECT id, user_name, action, summary, created_at FROM activity_log ORDER BY created_at DESC LIMIT 8`
    ),
  ]);

  let collectedToday = 0;
  let collectedThisMonth = 0;
  let collectedLastMonth = 0;
  const revenueByMethod: Record<PaymentMethod, number> = {
    cash: 0,
    easypaisa: 0,
    jazzcash: 0,
    bank: 0,
    other: 0,
  };
  const paidTodayMemberIds = new Set<string>();

  for (const p of allPayments) {
    const amt = Number(p.amount);
    if (p.paid_on === todayStr) {
      collectedToday += amt;
      paidTodayMemberIds.add(p.member_id);
    }
    if (p.paid_on.startsWith(thisMonthPrefix)) {
      collectedThisMonth += amt;
      if (p.method in revenueByMethod) {
        revenueByMethod[p.method] += amt;
      }
    } else if (p.paid_on.startsWith(lastMonthPrefix)) {
      collectedLastMonth += amt;
    }
  }

  // Build 12-month revenue series
  const revenueByMonth: Array<{ month: string; label: string; amount: number }> = [];
  for (let i = 11; i >= 0; i--) {
    const refDate = addMonthsClamped(todayStr.slice(0, 7) + '-01', -i, 1);
    const ym = yearMonthOf(refDate);
    const monthTotal = allPayments
      .filter((p) => p.paid_on.startsWith(ym))
      .reduce((s, p) => s + Number(p.amount), 0);
    revenueByMonth.push({
      month: ym,
      label: formatMonthName(refDate).slice(0, 3),
      amount: monthTotal,
    });
  }

  const overdueMembers = enriched
    .filter((m) => m.derived.derivedStatus === 'overdue')
    .sort((a, b) => b.derived.daysLate - a.derived.daysLate);

  const dueTodayMembers = enriched.filter((m) => m.derived.derivedStatus === 'due_today');

  const dueSoonMembers = enriched
    .filter(
      (m) =>
        m.status === 'active' &&
        m.derived.daysUntilNextDue !== null &&
        m.derived.daysUntilNextDue >= 0 &&
        m.derived.daysUntilNextDue <= 7
    )
    .sort((a, b) => (a.derived.daysUntilNextDue ?? 99) - (b.derived.daysUntilNextDue ?? 99));

  const paidTodayMembers = enriched.filter((m) => paidTodayMemberIds.has(m.id));

  const totalOwed = enriched.reduce((sum, m) => sum + m.derived.balance, 0);
  const dueSoon7Amount = dueSoonMembers.reduce((sum, m) => sum + m.derived.nextDueAmount, 0);

  let emailsSentToday = 0;
  let emailsFailedToday = 0;
  let emailsQueued = 0;
  for (const r of emailStatsRows) {
    const cnt = Number(r.cnt);
    if (r.status === 'sent') emailsSentToday = cnt;
    if (r.status === 'failed') emailsFailedToday = cnt;
    if (r.status === 'queued') emailsQueued = cnt;
  }

  // Also count total queued across all dates so banner/strip is accurate
  const totalQueuedRow = await exec.queryOne<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM messages WHERE channel = 'email' AND status = 'queued'`
  );
  emailsQueued = Number(totalQueuedRow?.cnt ?? emailsQueued);

  const totalFailedRow = await exec.queryOne<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM messages WHERE channel = 'email' AND status = 'failed'`
  );
  const emailsFailedTotal = Number(totalFailedRow?.cnt ?? 0);

  // Compute unclosed days in the last 14 days (days strictly before today where at least one active member had a due_date <= d unpaid on d, or had a cycle due on d, and no close exists)
  const closedSet = new Set(recentCloses.map((c) => c.close_date));
  const unclosedDays: string[] = [];
  for (let offset = 1; offset <= 14; offset++) {
    const d = addDays(todayStr, -offset);
    if (closedSet.has(d)) continue;
    // Check if any member had an open cycle due on or before d that wasn't already paid before d
    const hadDueOrOverdueOnD = enriched.some(
      (m) =>
        m.status === 'active' &&
        m.join_date <= d &&
        m.cycles.some(
          (c) => c.due_date <= d && (c.status === 'open' || (c.paid_on !== null && c.paid_on >= d))
        )
    );
    if (hadDueOrOverdueOnD) {
      unclosedDays.push(d);
    }
  }

  return {
    today: todayStr,
    collectedToday,
    collectedThisMonth,
    collectedLastMonth,
    totalOwed,
    overdueCount: overdueMembers.length,
    overdueMembers,
    dueTodayMembers,
    dueSoonMembers,
    dueSoon7Count: dueSoonMembers.length,
    dueSoon7Amount,
    paidTodayMembers,
    activeCount: enriched.filter((m) => m.status === 'active').length,
    frozenCount: enriched.filter((m) => m.status === 'frozen').length,
    inactiveCount: enriched.filter((m) => m.status === 'inactive').length,
    totalMembers: enriched.length,
    whatsappPendingCount: whatsappPendingRows.length,
    whatsappSentToday: Number(whatsappTodayRows[0]?.cnt ?? 0),
    emailsSentToday,
    emailsFailedToday,
    emailsFailedTotal,
    emailsQueued,
    revenueByMonth,
    revenueByMethod,
    todayClose: todayCloseRow,
    lastClosedDate: recentCloses.sort((a, b) => b.close_date.localeCompare(a.close_date))[0]?.close_date ?? null,
    unclosedDays,
    jobStatus: {
      lastDailyRun,
      lastWeeklyReport,
    },
    emailState: settings.email_state,
    featureAttendance: settings.feature_attendance,
    devDateOverride: settings.dev_date_override,
    recentActivity,
  };
}
