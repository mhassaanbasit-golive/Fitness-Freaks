import crypto from 'node:crypto';
import { db } from '../db/adapter.ts';
import { logActivity } from './audit.ts';
import { addDays, pkDateOfTimestamp, pkTimeHHMM, today } from './dates.ts';
import { getMemberEnrichedList, type MemberRow } from './fees.ts';
import { getAllSettings } from './settings.ts';

export interface PunchInput {
  device_user_id: string;
  timestamp: string;
}

export async function ingestDevicePunches(
  punches: PunchInput[],
  source: 'device' | 'import' = 'device'
): Promise<{ inserted: number; duplicates: number; unmatched: number }> {
  const members = await db.query<{ id: string; device_user_id: string | null }>(
    `SELECT id, device_user_id FROM members WHERE device_user_id IS NOT NULL`
  );
  const memberByDeviceId = new Map<string, string>();
  for (const m of members) {
    if (m.device_user_id) memberByDeviceId.set(m.device_user_id, m.id);
  }

  let inserted = 0;
  let duplicates = 0;
  let unmatched = 0;

  for (const p of punches) {
    const dt = new Date(p.timestamp);
    if (Number.isNaN(dt.getTime())) continue;
    const utcIso = dt.toISOString();
    const memberId = memberByDeviceId.get(p.device_user_id) ?? null;

    const res = await db.run(
      `INSERT INTO attendance_logs (id, member_id, device_user_id, punched_at, source)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (device_user_id, punched_at) DO NOTHING`,
      [crypto.randomUUID(), memberId, p.device_user_id, utcIso, source]
    );

    if (res.changes > 0) {
      inserted += 1;
      if (!memberId) unmatched += 1;
    } else {
      duplicates += 1;
    }
  }

  return { inserted, duplicates, unmatched };
}

export async function computeDeviceSync(): Promise<{
  disable: string[];
  enable: string[];
  generated_at: string;
}> {
  const settings = await getAllSettings();
  const todayStr = today();
  const enriched = await getMemberEnrichedList(todayStr);

  const disable: string[] = [];
  const enable: string[] = [];

  for (const m of enriched) {
    if (!m.device_user_id) continue;
    if (m.status === 'frozen' || m.status === 'inactive') {
      disable.push(m.device_user_id);
      continue;
    }
    if (settings.device_lock_enabled && m.derived.daysLate > settings.device_lock_grace_days) {
      disable.push(m.device_user_id);
    } else {
      enable.push(m.device_user_id);
    }
  }

  return {
    disable,
    enable,
    generated_at: new Date().toISOString(),
  };
}

export async function recordManualCheckIn(memberId: string, userId: string, userName: string): Promise<void> {
  const member = await db.queryOne<MemberRow>('SELECT * FROM members WHERE id = ?', [memberId]);
  if (!member) throw new Error('Member not found.');
  const deviceUserId = member.device_user_id || `manual-${member.member_code}`;
  const nowIso = new Date().toISOString();

  await db.run(
    `INSERT INTO attendance_logs (id, member_id, device_user_id, punched_at, source)
     VALUES (?, ?, ?, ?, 'manual')
     ON CONFLICT (device_user_id, punched_at) DO NOTHING`,
    [crypto.randomUUID(), member.id, deviceUserId, nowIso]
  );

  await logActivity({
    userId,
    userName,
    action: 'manual_checkin',
    entityType: 'member',
    entityId: member.id,
    summary: `${userName} checked in ${member.full_name}.`,
  });
}

export async function linkDeviceUserId(
  deviceUserId: string,
  memberId: string,
  userId: string,
  userName: string
): Promise<void> {
  await db.tx(async (tx) => {
    await tx.run(`UPDATE members SET device_user_id = ? WHERE id = ?`, [deviceUserId, memberId]);
    await tx.run(`UPDATE attendance_logs SET member_id = ? WHERE device_user_id = ?`, [memberId, deviceUserId]);
    await logActivity(
      {
        userId,
        userName,
        action: 'device_id_linked',
        entityType: 'member',
        entityId: memberId,
        summary: `Developer: ${userName} linked device ID ${deviceUserId} to member.`,
      },
      tx
    );
  });
}

export async function getAttendanceOverview(dateStr: string) {
  const logs = await db.query<{
    id: string;
    member_id: string | null;
    device_user_id: string;
    punched_at: string;
    source: string;
  }>(`SELECT * FROM attendance_logs ORDER BY punched_at DESC LIMIT 2000`);

  const members = await db.query<MemberRow>(`SELECT * FROM members`);
  const memberMap = new Map(members.map((m) => [m.id, m]));

  const monthPrefix = dateStr.slice(0, 7);
  const dayCheckInsMap = new Map<string, { memberId: string; memberName: string; memberCode: string; firstPunchTime: string; source: string }>();
  const memberMonthDays = new Map<string, Set<string>>();
  const heatStripMap = new Map<string, Set<string>>();
  const unmatchedMap = new Map<string, { device_user_id: string; count: number; lastPunch: string }>();

  for (const log of logs) {
    const pkDate = pkDateOfTimestamp(log.punched_at);
    if (!log.member_id) {
      const existing = unmatchedMap.get(log.device_user_id);
      if (!existing) {
        unmatchedMap.set(log.device_user_id, {
          device_user_id: log.device_user_id,
          count: 1,
          lastPunch: log.punched_at,
        });
      } else {
        existing.count += 1;
      }
      continue;
    }

    const member = memberMap.get(log.member_id);
    if (!member) continue;

    // 1 visit per calendar day
    if (pkDate === dateStr) {
      const timeLabel = pkTimeHHMM(log.punched_at);
      // Since sorted DESC, overwrite so we keep earliest punch time of the day
      dayCheckInsMap.set(log.member_id, {
        memberId: log.member_id,
        memberName: member.full_name,
        memberCode: member.member_code,
        firstPunchTime: timeLabel,
        source: log.source,
      });
    }

    if (pkDate.startsWith(monthPrefix)) {
      const set = memberMonthDays.get(log.member_id) ?? new Set<string>();
      set.add(pkDate);
      memberMonthDays.set(log.member_id, set);
    }

    const heatSet = heatStripMap.get(pkDate) ?? new Set<string>();
    heatSet.add(log.member_id);
    heatStripMap.set(pkDate, heatSet);
  }

  const heatStrip: Array<{ date: string; visits: number }> = [];
  for (let i = 29; i >= 0; i--) {
    const d = addDays(dateStr, -i);
    heatStrip.push({ date: d, visits: heatStripMap.get(d)?.size ?? 0 });
  }

  return {
    date: dateStr,
    checkIns: Array.from(dayCheckInsMap.values()),
    visitsThisMonth: Array.from(memberMonthDays.entries())
      .map(([memberId, dates]) => ({
        memberId,
        memberName: memberMap.get(memberId)?.full_name ?? '',
        memberCode: memberMap.get(memberId)?.member_code ?? '',
        visits: dates.size,
      }))
      .sort((a, b) => b.visits - a.visits),
    heatStrip,
    unmatched: Array.from(unmatchedMap.values()),
  };
}

export async function getMemberAttendanceStats(memberId: string, dateStr: string) {
  const logs = await db.query<{ punched_at: string }>(
    `SELECT punched_at FROM attendance_logs WHERE member_id = ? ORDER BY punched_at DESC`,
    [memberId]
  );

  const uniqueDays = Array.from(new Set(logs.map((l) => pkDateOfTimestamp(l.punched_at)))).sort();
  const monthPrefix = dateStr.slice(0, 7);
  const monthDays = uniqueDays.filter((d) => d.startsWith(monthPrefix));
  const lastVisitDate = uniqueDays.length > 0 ? uniqueDays[uniqueDays.length - 1] : null;
  const recent30 = uniqueDays.filter((d) => d >= addDays(dateStr, -29));
  const avgPerWeek = Math.round((recent30.length / 4.28) * 10) / 10;

  return {
    monthDays,
    visitsThisMonth: monthDays.length,
    totalVisits: uniqueDays.length,
    lastVisitDate,
    avgPerWeek,
  };
}
