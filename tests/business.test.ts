import { describe, expect, test } from 'vitest';
import {
  addDays,
  addMonthsClamped,
  dayOfMonth,
  diffDays,
  formatHuman,
  formatShortDate,
  isSunday,
  isValidYMD,
  mostRecentSunday,
  parseFlexibleDate,
  startOfWeek,
} from '../server/services/dates.ts';
import { deriveMemberState, planFifoAllocation, type FeeCycleRow } from '../server/services/fees.ts';
import { decideDailyMessageForMember } from '../server/services/messaging.ts';
import { formatPhoneLocal, normalisePhone, whatsappDigits } from '../server/services/phone.ts';
import { renderEmailHtml, renderTemplateText, selectOverdueTemplateKey } from '../server/services/templates.ts';
import {
  DEVICE_GUIDE_STORAGE_KEY,
  detectDevicePlatform,
  hasSeenDeviceGuide,
  markDeviceGuideSeen,
  shouldAutoShowDeviceGuide,
} from '../src/lib/deviceGuide.ts';

function makeCycle(partial: Partial<FeeCycleRow> & { id: string; due_date: string }): FeeCycleRow {
  return {
    member_id: 'm1',
    amount_due: 5000,
    amount_paid: 0,
    status: 'open',
    paid_on: null,
    created_at: '2026-01-01T00:00:00Z',
    ...partial,
  };
}

describe('dates & Pakistani formatting', () => {
  test('1. addMonthsClamped handles Jan 31 -> Feb 28 (non-leap)', () => {
    expect(addMonthsClamped('2026-01-31', 1, 31)).toBe('2026-02-28');
  });

  test('2. addMonthsClamped handles Jan 31 -> Feb 29 (leap year 2024)', () => {
    expect(addMonthsClamped('2024-01-31', 1, 31)).toBe('2024-02-29');
  });

  test('3. addMonthsClamped restores anchor day 31 in March', () => {
    expect(addMonthsClamped('2026-02-28', 1, 31)).toBe('2026-03-31');
  });

  test('4. addMonthsClamped handles Nov 30 -> Feb 28 then restores 30 in March', () => {
    const jan = addMonthsClamped('2026-11-30', 2, 30);
    const feb = addMonthsClamped('2026-11-30', 3, 30);
    const mar = addMonthsClamped('2026-11-30', 4, 30);
    expect(jan).toBe('2027-01-30');
    expect(feb).toBe('2027-02-28');
    expect(mar).toBe('2027-03-30');
  });

  test('5. addDays crosses month and year boundaries cleanly', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-12-02', -2)).toBe('2026-11-30');
  });

  test('6. diffDays computes signed calendar day delta', () => {
    expect(diffDays('2026-12-02', '2026-11-08')).toBe(24);
    expect(diffDays('2026-12-02', '2026-12-04')).toBe(-2);
  });

  test('7. formatHuman and formatShortDate format Pakistani English dates without ISO', () => {
    expect(formatHuman('2026-12-02')).toBe('2 Dec 2026');
    expect(formatShortDate('2026-12-02')).toBe('2 Dec');
  });

  test('8. isSunday and mostRecentSunday work accurately', () => {
    expect(isSunday('2026-12-06')).toBe(true);
    expect(isSunday('2026-12-02')).toBe(false);
    expect(mostRecentSunday('2026-12-02')).toBe('2026-11-29');
    expect(mostRecentSunday('2026-12-06')).toBe('2026-12-06');
  });

  test('9. startOfWeek returns Monday of that week', () => {
    expect(startOfWeek('2026-12-02')).toBe('2026-11-30');
    expect(startOfWeek('2026-12-06')).toBe('2026-11-30');
  });

  test('10. parseFlexibleDate parses ISO, DD/MM/YYYY, DD-MM-YYYY, and DD Mon YYYY', () => {
    expect(parseFlexibleDate('2026-12-02')).toBe('2026-12-02');
    expect(parseFlexibleDate('02/12/2026')).toBe('2026-12-02');
    expect(parseFlexibleDate('8-11-2026')).toBe('2026-11-08');
    expect(parseFlexibleDate('31 Dec 2025')).toBe('2025-12-31');
  });

  test('11. parseFlexibleDate rejects invalid calendar dates like Feb 30', () => {
    expect(parseFlexibleDate('30/02/2026')).toBeNull();
    expect(isValidYMD('2026-02-30')).toBe(false);
  });

  test('12. dayOfMonth returns integer day', () => {
    expect(dayOfMonth('2026-12-08')).toBe(8);
  });
});

describe('phone normalisation', () => {
  test('13. normalises 03XX local mobile with spaces/dashes', () => {
    expect(normalisePhone('0300 1234567')).toEqual({ ok: true, e164: '+923001234567' });
    expect(normalisePhone('0336-0055588')).toEqual({ ok: true, e164: '+923360055588' });
  });

  test('14. normalises 10-digit 3XXXXXXXXX without leading zero', () => {
    expect(normalisePhone('3360055588')).toEqual({ ok: true, e164: '+923360055588' });
  });

  test('15. normalises +92, 92, and 0092 formats', () => {
    expect(normalisePhone('+92 336 0055588')).toEqual({ ok: true, e164: '+923360055588' });
    expect(normalisePhone('923360055588')).toEqual({ ok: true, e164: '+923360055588' });
    expect(normalisePhone('00923360055588')).toEqual({ ok: true, e164: '+923360055588' });
  });

  test('16. rejects landline or invalid numbers cleanly', () => {
    expect(normalisePhone('04235712345').ok).toBe(false);
    expect(normalisePhone('12345').ok).toBe(false);
    expect(normalisePhone('').ok).toBe(false);
  });

  test('17. formatPhoneLocal and whatsappDigits output expected formats', () => {
    expect(formatPhoneLocal('+923360055588')).toBe('0336 0055588');
    expect(whatsappDigits('+923360055588')).toBe('923360055588');
  });
});

describe('fee cycle state derivation & FIFO allocation', () => {
  const today = '2026-12-02';

  test('18. derives overdue member with exact daysLate and balance', () => {
    const cycles = [
      makeCycle({ id: 'c1', due_date: '2026-11-08', amount_due: 5000, amount_paid: 0 }),
      makeCycle({ id: 'c2', due_date: '2026-12-08', amount_due: 5000, amount_paid: 0 }),
    ];
    const d = deriveMemberState({ status: 'active', monthly_fee: 5000, discount: 0 }, cycles, today);
    expect(d.derivedStatus).toBe('overdue');
    expect(d.daysLate).toBe(24);
    expect(d.balance).toBe(5000);
    expect(d.subLabel).toBe('24 days late');
  });

  test('19. derives due_today when oldest open cycle equals today', () => {
    const cycles = [makeCycle({ id: 'c1', due_date: '2026-12-02', amount_due: 5000, amount_paid: 0 })];
    const d = deriveMemberState({ status: 'active', monthly_fee: 5000, discount: 0 }, cycles, today);
    expect(d.derivedStatus).toBe('due_today');
    expect(d.balance).toBe(5000);
  });

  test('20. derives due_soon within 3 days ahead and balance 0', () => {
    const cycles = [makeCycle({ id: 'c1', due_date: '2026-12-04', amount_due: 5000, amount_paid: 0 })];
    const d = deriveMemberState({ status: 'active', monthly_fee: 5000, discount: 0 }, cycles, today);
    expect(d.derivedStatus).toBe('due_soon');
    expect(d.daysUntilNextDue).toBe(2);
    expect(d.balance).toBe(0);
    expect(d.subLabel).toBe('Due in 2 days');
  });

  test('21. derives paid when oldest open cycle is >3 days away', () => {
    const cycles = [makeCycle({ id: 'c1', due_date: '2026-12-20', amount_due: 5000, amount_paid: 0 })];
    const d = deriveMemberState({ status: 'active', monthly_fee: 5000, discount: 0 }, cycles, today);
    expect(d.derivedStatus).toBe('paid');
    expect(d.balance).toBe(0);
  });

  test('22. flags partial payment when oldest open cycle has amount_paid > 0', () => {
    const cycles = [makeCycle({ id: 'c1', due_date: '2026-11-28', amount_due: 5000, amount_paid: 2000 })];
    const d = deriveMemberState({ status: 'active', monthly_fee: 5000, discount: 0 }, cycles, today);
    expect(d.derivedStatus).toBe('overdue');
    expect(d.isPartial).toBe(true);
    expect(d.balance).toBe(3000);
  });

  test('23. frozen member keeps balance snapshot but daysLate = 0 and status frozen', () => {
    const cycles = [makeCycle({ id: 'c1', due_date: '2026-11-08', amount_due: 5000, amount_paid: 0 })];
    const d = deriveMemberState({ status: 'frozen', monthly_fee: 5000, discount: 0 }, cycles, today);
    expect(d.derivedStatus).toBe('frozen');
    expect(d.daysLate).toBe(0);
    expect(d.balance).toBe(5000);
  });

  test('24. inactive member returns inactive status and daysLate = 0', () => {
    const cycles = [makeCycle({ id: 'c1', due_date: '2026-11-08', amount_due: 5000, amount_paid: 0 })];
    const d = deriveMemberState({ status: 'inactive', monthly_fee: 5000, discount: 0 }, cycles, today);
    expect(d.derivedStatus).toBe('inactive');
    expect(d.daysLate).toBe(0);
  });

  test('25. sums multiple overdue cycles up to today in balance', () => {
    const cycles = [
      makeCycle({ id: 'c1', due_date: '2026-10-08', amount_due: 5000, amount_paid: 0 }),
      makeCycle({ id: 'c2', due_date: '2026-11-08', amount_due: 5000, amount_paid: 0 }),
      makeCycle({ id: 'c3', due_date: '2026-12-08', amount_due: 5000, amount_paid: 0 }),
    ];
    const d = deriveMemberState({ status: 'active', monthly_fee: 5000, discount: 0 }, cycles, today);
    expect(d.balance).toBe(10000);
    expect(d.daysLate).toBe(55);
  });

  test('26. FIFO allocation closes oldest cycle first then leaves partial on second', () => {
    const cycles = [
      makeCycle({ id: 'c1', due_date: '2026-11-08', amount_due: 5000, amount_paid: 0 }),
      makeCycle({ id: 'c2', due_date: '2026-12-08', amount_due: 5000, amount_paid: 0 }),
    ];
    const alloc = planFifoAllocation(cycles, 7000);
    expect(alloc).toEqual([
      { cycleId: 'c1', apply: 5000, closesCycle: true },
      { cycleId: 'c2', apply: 2000, closesCycle: false },
    ]);
  });

  test('27. FIFO allocation handles partial payment on partially paid cycle', () => {
    const cycles = [
      makeCycle({ id: 'c1', due_date: '2026-11-08', amount_due: 5000, amount_paid: 2000 }),
      makeCycle({ id: 'c2', due_date: '2026-12-08', amount_due: 5000, amount_paid: 0 }),
    ];
    const alloc = planFifoAllocation(cycles, 3000);
    expect(alloc).toEqual([{ cycleId: 'c1', apply: 3000, closesCycle: true }]);
  });

  test('28. FIFO allocation carries surplus onto final open cycle', () => {
    const cycles = [
      makeCycle({ id: 'c1', due_date: '2026-12-01', amount_due: 5000, amount_paid: 0 }),
    ];
    const alloc = planFifoAllocation(cycles, 10000);
    expect(alloc).toEqual([{ cycleId: 'c1', apply: 10000, closesCycle: true }]);
  });
});

describe('messaging planner & templates', () => {
  const settings = { pre_due_days: 2, overdue_start_days: 2, due_day_nudge_enabled: false };
  const activeMember = {
    status: 'active' as const,
    messages_enabled: 1,
    messages_start_date: null,
    promise_until: null,
  };

  test('29. plans pre_due exactly pre_due_days before due date', () => {
    const cycles = [makeCycle({ id: 'c1', due_date: '2026-12-04' })];
    const decision = decideDailyMessageForMember(activeMember, cycles, '2026-12-02', settings);
    expect(decision?.type).toBe('pre_due');
    expect(decision?.amount).toBe(5000);
  });

  test('30. does NOT plan pre_due 3 days or 1 day before due date', () => {
    const c3 = [makeCycle({ id: 'c1', due_date: '2026-12-05' })];
    const c1 = [makeCycle({ id: 'c1', due_date: '2026-12-03' })];
    expect(decideDailyMessageForMember(activeMember, c3, '2026-12-02', settings)).toBeNull();
    expect(decideDailyMessageForMember(activeMember, c1, '2026-12-02', settings)).toBeNull();
  });

  test('31. plans overdue starting at overdue_start_days (day 2 late)', () => {
    const day1Late = [makeCycle({ id: 'c1', due_date: '2026-12-01' })];
    const day2Late = [makeCycle({ id: 'c1', due_date: '2026-11-30' })];
    expect(decideDailyMessageForMember(activeMember, day1Late, '2026-12-02', settings)).toBeNull();
    const res = decideDailyMessageForMember(activeMember, day2Late, '2026-12-02', settings);
    expect(res?.type).toBe('overdue');
    expect(res?.daysLate).toBe(2);
  });

  test('32. overdue beats pre_due when member has both an overdue cycle and upcoming cycle', () => {
    const cycles = [
      makeCycle({ id: 'c1', due_date: '2026-11-08' }),
      makeCycle({ id: 'c2', due_date: '2026-12-04' }),
    ];
    const res = decideDailyMessageForMember(activeMember, cycles, '2026-12-02', settings);
    expect(res?.type).toBe('overdue');
    expect(res?.cycle.id).toBe('c1');
  });

  test('33. member on grace day (1 day late) with upcoming cycle does NOT leak pre_due', () => {
    const cycles = [
      makeCycle({ id: 'c1', due_date: '2026-12-01' }),
      makeCycle({ id: 'c2', due_date: '2026-12-04' }),
    ];
    expect(decideDailyMessageForMember(activeMember, cycles, '2026-12-02', settings)).toBeNull();
  });

  test('34. active promise_until suppresses overdue reminder until date passes', () => {
    const cycles = [makeCycle({ id: 'c1', due_date: '2026-11-08' })];
    const promised = { ...activeMember, promise_until: '2026-12-05' };
    expect(decideDailyMessageForMember(promised, cycles, '2026-12-02', settings)).toBeNull();
    expect(decideDailyMessageForMember(promised, cycles, '2026-12-05', settings)).toBeNull();
    expect(decideDailyMessageForMember(promised, cycles, '2026-12-06', settings)?.type).toBe('overdue');
  });

  test('35. frozen, inactive, or messages_enabled=0 suppresses all messages', () => {
    const cycles = [makeCycle({ id: 'c1', due_date: '2026-11-08' })];
    expect(decideDailyMessageForMember({ ...activeMember, status: 'frozen' }, cycles, '2026-12-02', settings)).toBeNull();
    expect(decideDailyMessageForMember({ ...activeMember, status: 'inactive' }, cycles, '2026-12-02', settings)).toBeNull();
    expect(decideDailyMessageForMember({ ...activeMember, messages_enabled: 0 }, cycles, '2026-12-02', settings)).toBeNull();
  });

  test('36. messages_start_date suppresses messages before start date', () => {
    const cycles = [makeCycle({ id: 'c1', due_date: '2026-11-08' })];
    const imported = { ...activeMember, messages_start_date: '2026-12-10' };
    expect(decideDailyMessageForMember(imported, cycles, '2026-12-02', settings)).toBeNull();
    expect(decideDailyMessageForMember(imported, cycles, '2026-12-10', settings)?.type).toBe('overdue');
  });

  test('37. due_today nudge only triggers when setting enabled', () => {
    const cycles = [makeCycle({ id: 'c1', due_date: '2026-12-02' })];
    expect(decideDailyMessageForMember(activeMember, cycles, '2026-12-02', settings)).toBeNull();
    expect(
      decideDailyMessageForMember(activeMember, cycles, '2026-12-02', { ...settings, due_day_nudge_enabled: true })?.type
    ).toBe('due_today');
  });

  test('38. selectOverdueTemplateKey picks 2-4, 5-9, and 10+ tiers accurately', () => {
    expect(selectOverdueTemplateKey(2)).toBe('overdue_2_4');
    expect(selectOverdueTemplateKey(4)).toBe('overdue_2_4');
    expect(selectOverdueTemplateKey(5)).toBe('overdue_5_9');
    expect(selectOverdueTemplateKey(9)).toBe('overdue_5_9');
    expect(selectOverdueTemplateKey(10)).toBe('overdue_10_plus');
    expect(selectOverdueTemplateKey(24)).toBe('overdue_10_plus');
  });

  test('39. renderTemplateText strips blank gym_phone cleanly without leaving placeholders', () => {
    const txt = renderTemplateText('Hi {first_name},\nTeam {gym_name}\n{gym_phone}', {
      first_name: 'Bilal',
      gym_name: 'Fitness Freaks',
      gym_phone: '',
    });
    expect(txt).toBe('Hi Bilal,\nTeam Fitness Freaks');
    expect(txt).not.toContain('{');
  });

  test('40. renderEmailHtml escapes HTML injection and builds dark 600px layout', () => {
    const html = renderEmailHtml({
      gymName: 'Fitness Freaks',
      gymAddress: 'DHA EME Sector, Lahore',
      bodyText: 'Hello <script>alert(1)</script>',
    });
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('max-width:600px');
  });
});

describe('new-device onboarding guide helpers', () => {
  test('41. detectDevicePlatform distinguishes ios, android, and desktop user agents', () => {
    expect(
      detectDevicePlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15')
    ).toBe('ios');
    expect(
      detectDevicePlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36')
    ).toBe('android');
    expect(
      detectDevicePlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0')
    ).toBe('desktop');
  });

  test('42. storage helpers track per-device onboarding flag safely', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };
    expect(hasSeenDeviceGuide(storage)).toBe(false);
    markDeviceGuideSeen(storage);
    expect(map.get(DEVICE_GUIDE_STORAGE_KEY)).toBe('1');
    expect(hasSeenDeviceGuide(storage)).toBe(true);
    expect(hasSeenDeviceGuide(null)).toBe(false);
  });

  test('43. shouldAutoShowDeviceGuide respects fresh device, autostart=1, tourActive, and mustChangePassword', () => {
    const freshStorage = { getItem: () => null };
    const seenStorage = { getItem: () => '1' };

    expect(
      shouldAutoShowDeviceGuide({
        storage: freshStorage,
        search: '',
        tourActive: false,
        mustChangePassword: false,
      })
    ).toBe(true);

    expect(
      shouldAutoShowDeviceGuide({
        storage: seenStorage,
        search: '',
        tourActive: false,
        mustChangePassword: false,
      })
    ).toBe(false);

    expect(
      shouldAutoShowDeviceGuide({
        storage: freshStorage,
        search: '?autostart=1',
        tourActive: false,
        mustChangePassword: false,
      })
    ).toBe(false);

    expect(
      shouldAutoShowDeviceGuide({
        storage: freshStorage,
        search: '',
        tourActive: true,
        mustChangePassword: false,
      })
    ).toBe(false);

    expect(
      shouldAutoShowDeviceGuide({
        storage: freshStorage,
        search: '',
        tourActive: false,
        mustChangePassword: true,
      })
    ).toBe(false);
  });
});
