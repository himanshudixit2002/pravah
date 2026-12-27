import { describe, expect, it } from 'vitest';
import { checkSlot, offeredSlots, slotKey, validateSlotSettings } from './delivery-slot';
import { addDays, daysBetween, isIsoDate, localDateTime, weekdayOf } from './local-time';
import { FIXTURE_NOW, aSlotSettings } from './testing/fixtures';

const IST = 'Asia/Kolkata';

describe('local time helpers', () => {
  it('reads the wall clock in the business time zone', () => {
    expect(localDateTime(FIXTURE_NOW, IST)).toEqual({ date: '2026-04-01', time: '09:00' });
    expect(localDateTime(new Date('2026-03-31T19:00:00Z'), IST)).toEqual({
      date: '2026-04-01',
      time: '00:30',
    });
  });

  it('does calendar arithmetic and weekdays', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(daysBetween('2026-04-01', '2026-03-30')).toBe(-2);
    expect(weekdayOf('2026-04-01')).toBe('wed');
    expect(weekdayOf('2026-04-05')).toBe('sun');
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-02-28')).toBe(true);
  });
});

describe('offeredSlots', () => {
  it('starts after the lead time and skips closed days', () => {
    // 09:00 Wed + 2 h lead → first slot 11:00; Wed-Fri offered (Sat/Sun closed, horizon 3 days).
    const slots = offeredSlots(aSlotSettings(), FIXTURE_NOW, IST);
    expect(slots[0]).toEqual({ date: '2026-04-01', start: '11:00', end: '12:00', remaining: 3 });
    expect(slots.filter((s) => s.date === '2026-04-01').map((s) => s.start)).toEqual([
      '11:00',
      '12:00',
      '16:00',
      '17:00',
      '18:00',
      '19:00',
    ]);
    expect(new Set(slots.map((s) => s.date))).toEqual(
      new Set(['2026-04-01', '2026-04-02', '2026-04-03']),
    );
  });

  it('subtracts taken places and hides full slots', () => {
    const taken = new Map([
      ['2026-04-01 11:00', 3],
      ['2026-04-01 12:00', 1],
    ]);
    const slots = offeredSlots(aSlotSettings(), FIXTURE_NOW, IST, taken);
    expect(slots[0]).toMatchObject({ start: '12:00', remaining: 2 });
    expect(slots.some((s) => slotKey(s) === '2026-04-01 11:00')).toBe(false);
  });

  it('offers nothing when slots are off and unlimited places without a capacity', () => {
    expect(offeredSlots(aSlotSettings({ enabled: false }), FIXTURE_NOW, IST)).toEqual([]);
    expect(
      offeredSlots(aSlotSettings({ capacity: null }), FIXTURE_NOW, IST)[0]?.remaining,
    ).toBeNull();
  });
});

describe('checkSlot', () => {
  const settings = aSlotSettings();
  const check = (slot: { date: string; start: string; end: string }) =>
    checkSlot(settings, slot, FIXTURE_NOW, IST);

  it('accepts an offered slot', () => {
    expect(check({ date: '2026-04-02', start: '10:00', end: '11:00' }).ok).toBe(true);
  });

  it.each([
    [{ date: '2026-04-01', start: '10:00', end: '11:00' }, 'too soon to prepare'],
    [{ date: '2026-04-04', start: '10:00', end: '11:00' }, 'outside the booking horizon'],
    [{ date: '2026-03-31', start: '10:00', end: '11:00' }, 'outside the booking horizon'],
    [{ date: '2026-04-02', start: '10:30', end: '11:30' }, 'not one of the delivery windows'],
    [{ date: '2026-04-02', start: '12:30', end: '13:30' }, 'not one of the delivery windows'],
    [{ date: '2026-04-02', start: '10:00', end: '12:00' }, 'wrong slot length'],
    [{ date: '2026-02-30', start: '10:00', end: '11:00' }, 'malformed slot'],
  ])('refuses %o (%s)', (slot, reason) => {
    const result = check(slot);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('ORDER_SLOT_UNAVAILABLE');
      expect(result.error.details).toMatchObject({ reason });
    }
  });

  it('refuses any slot when the business does not take bookings', () => {
    const result = checkSlot(
      aSlotSettings({ enabled: false }),
      { date: '2026-04-02', start: '10:00', end: '11:00' },
      FIXTURE_NOW,
      IST,
    );
    expect(result.ok).toBe(false);
  });
});

describe('validateSlotSettings', () => {
  it('sorts windows and keeps required only when enabled', () => {
    const settings = aSlotSettings({
      required: true,
      weekly: {
        ...aSlotSettings().weekly,
        mon: [
          { from: '16:00', to: '18:00' },
          { from: '09:00', to: '11:00' },
        ],
      },
    });
    const valid = validateSlotSettings(settings);
    expect(valid.ok && valid.value.weekly.mon.map((w) => w.from)).toEqual(['09:00', '16:00']);
    const off = validateSlotSettings(aSlotSettings({ enabled: false, required: true }));
    expect(off.ok && off.value.required).toBe(false);
  });

  it.each([
    [{ slotMinutes: 50 }, 'slot length'],
    [{ leadMinutes: -1 }, 'lead time'],
    [{ daysAhead: 31 }, 'offered for 1 to 30 days'],
    [{ capacity: 0 }, 'capacity'],
  ])('refuses %o', (patch, reason) => {
    const result = validateSlotSettings(aSlotSettings(patch));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(String(result.error.details.reason)).toContain(reason);
  });

  it('refuses overlapping, short or malformed windows and an empty week', () => {
    const week = aSlotSettings().weekly;
    const overlap = {
      ...week,
      tue: [
        { from: '10:00', to: '13:00' },
        { from: '12:00', to: '14:00' },
      ],
    };
    expect(validateSlotSettings(aSlotSettings({ weekly: overlap })).ok).toBe(false);
    const short = { ...week, tue: [{ from: '10:00', to: '10:30' }] };
    expect(validateSlotSettings(aSlotSettings({ weekly: short })).ok).toBe(false);
    const malformed = { ...week, tue: [{ from: '25:00', to: '26:00' }] };
    expect(validateSlotSettings(aSlotSettings({ weekly: malformed })).ok).toBe(false);
    const empty = { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] };
    expect(validateSlotSettings(aSlotSettings({ weekly: empty })).ok).toBe(false);
    expect(validateSlotSettings(aSlotSettings({ weekly: empty, enabled: false })).ok).toBe(true);
  });
});
