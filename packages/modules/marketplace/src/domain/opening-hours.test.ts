import { FixedClock } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { localDateTime, previousDate, previousWeekday } from './local-time';
import {
  hasAnyHours,
  isOpenAt,
  isOvernight,
  openingStatus,
  validateHolidays,
  validateTimezone,
  validateWeeklyHours,
  type WeeklyHours,
} from './opening-hours';

const IST = 'Asia/Kolkata';

const HOURS: WeeklyHours = {
  mon: [
    { open: '09:00', close: '13:00' },
    { open: '16:00', close: '21:00' },
  ],
  tue: [{ open: '20:00', close: '24:00' }],
  // Saturday night service runs past midnight into Sunday morning.
  sat: [{ open: '18:00', close: '02:00' }],
};

/** IST is UTC+05:30: `istAt('2026-10-26', '10:00')` is 04:30Z. */
function istAt(date: string, time: string): Date {
  return new Date(new Date(`${date}T${time}:00+05:30`).toISOString());
}

describe('local time', () => {
  it('reads the wall clock in the business time zone', () => {
    const clock = new FixedClock('2026-10-25T20:00:00.000Z');
    expect(localDateTime(clock.now(), IST)).toEqual({
      date: '2026-10-26',
      time: '01:30',
      weekday: 'mon',
    });
    expect(localDateTime(clock.now(), 'UTC')).toEqual({
      date: '2026-10-25',
      time: '20:00',
      weekday: 'sun',
    });
  });

  it('steps back one calendar day and one weekday', () => {
    expect(previousDate('2026-03-01')).toBe('2026-02-28');
    expect(previousDate('2028-03-01')).toBe('2028-02-29');
    expect(previousWeekday('mon')).toBe('sun');
    expect(previousWeekday('sun')).toBe('sat');
  });
});

describe('open now (FixedClock, Asia/Kolkata)', () => {
  it('is open inside a range and closed between ranges; close is exclusive, open inclusive', () => {
    const clock = new FixedClock(istAt('2026-10-26', '10:00'));
    expect(isOpenAt(HOURS, [], IST, clock.now())).toBe(true);
    clock.set(istAt('2026-10-26', '14:00'));
    expect(isOpenAt(HOURS, [], IST, clock.now())).toBe(false);
    clock.set(istAt('2026-10-26', '09:00'));
    expect(isOpenAt(HOURS, [], IST, clock.now())).toBe(true);
    clock.set(istAt('2026-10-26', '21:00'));
    expect(isOpenAt(HOURS, [], IST, clock.now())).toBe(false);
  });

  it('keeps an overnight range open across midnight until its closing time', () => {
    const clock = new FixedClock(istAt('2026-10-24', '23:30'));
    expect(isOpenAt(HOURS, [], IST, clock.now())).toBe(true);
    clock.set(istAt('2026-10-25', '01:30'));
    expect(isOpenAt(HOURS, [], IST, clock.now())).toBe(true);
    clock.set(istAt('2026-10-25', '02:00'));
    expect(isOpenAt(HOURS, [], IST, clock.now())).toBe(false);
    clock.set(istAt('2026-10-24', '17:59'));
    expect(isOpenAt(HOURS, [], IST, clock.now())).toBe(false);
  });

  it('treats 24:00 as midnight', () => {
    expect(isOpenAt(HOURS, [], IST, istAt('2026-10-27', '23:59'))).toBe(true);
    expect(isOpenAt(HOURS, [], IST, istAt('2026-10-28', '00:00'))).toBe(false);
  });

  it('cancels ranges that start on a holiday, including their overnight tail', () => {
    const holidays = ['2026-10-24'];
    expect(isOpenAt(HOURS, holidays, IST, istAt('2026-10-24', '23:30'))).toBe(false);
    expect(isOpenAt(HOURS, holidays, IST, istAt('2026-10-25', '01:30'))).toBe(false);
  });

  it('lets the previous evening run into a holiday morning', () => {
    const status = openingStatus(HOURS, ['2026-10-25'], IST, istAt('2026-10-25', '01:30'));
    expect(status).toEqual({ isOpen: true, weekday: 'sun', isHoliday: true, todayRanges: [] });
  });

  it('answers in the business zone, not the server zone', () => {
    // 04:30Z is 10:00 in Kolkata (open) but 04:30 in UTC (closed).
    const at = new Date('2026-10-26T04:30:00.000Z');
    expect(isOpenAt(HOURS, [], IST, at)).toBe(true);
    expect(isOpenAt(HOURS, [], 'UTC', at)).toBe(false);
  });

  it('reports the ranges that start today', () => {
    const status = openingStatus(HOURS, [], IST, istAt('2026-10-26', '08:00'));
    expect(status.isOpen).toBe(false);
    expect(status.weekday).toBe('mon');
    expect(status.todayRanges).toHaveLength(2);
    expect(hasAnyHours(HOURS)).toBe(true);
    expect(hasAnyHours({})).toBe(false);
  });
});

describe('validateWeeklyHours', () => {
  it('sorts ranges and recognises overnight ranges', () => {
    const result = validateWeeklyHours({
      fri: [
        { open: '18:00', close: '01:00' },
        { open: '08:00', close: '12:00' },
      ],
    });
    expect(result.ok && result.value.fri).toEqual([
      { open: '08:00', close: '12:00' },
      { open: '18:00', close: '01:00' },
    ]);
    expect(isOvernight({ open: '18:00', close: '01:00' })).toBe(true);
    expect(isOvernight({ open: '18:00', close: '24:00' })).toBe(false);
  });

  it.each([
    [{ funday: [{ open: '09:00', close: '10:00' }] }, 'unknown day'],
    [{ mon: [{ open: '9:00', close: '10:00' }] }, 'HH:MM'],
    [{ mon: [{ open: '24:00', close: '10:00' }] }, 'HH:MM'],
    [{ mon: [{ open: '10:00', close: '10:00' }] }, 'empty range'],
    [
      {
        mon: [
          { open: '09:00', close: '13:00' },
          { open: '12:00', close: '15:00' },
        ],
      },
      'overlap',
    ],
    [
      {
        mon: [
          { open: '20:00', close: '02:00' },
          { open: '22:00', close: '03:00' },
        ],
      },
      'overlap',
    ],
    [
      {
        mon: [
          { open: '01:00', close: '02:00' },
          { open: '03:00', close: '04:00' },
          { open: '05:00', close: '06:00' },
          { open: '07:00', close: '08:00' },
          { open: '09:00', close: '10:00' },
        ],
      },
      'at most 4',
    ],
  ])('rejects %j (%s)', (hours, reason) => {
    const result = validateWeeklyHours(hours as WeeklyHours);
    expect(!result.ok && result.error.code).toBe('MARKETPLACE_INVALID_HOURS');
    expect(!result.ok && String(result.error.details.reason)).toContain(reason);
  });
});

describe('validateHolidays and validateTimezone', () => {
  it('sorts holidays, trims labels and refuses duplicates or bad dates', () => {
    const result = validateHolidays([
      { date: '2026-11-08', label: ' Diwali ' },
      { date: '2026-10-02', label: '  ' },
    ]);
    expect(result.ok && result.value).toEqual([
      { date: '2026-10-02', label: null },
      { date: '2026-11-08', label: 'Diwali' },
    ]);
    const duplicate = validateHolidays([
      { date: '2026-11-08', label: null },
      { date: '2026-11-08', label: 'again' },
    ]);
    expect(!duplicate.ok && duplicate.error.code).toBe('MARKETPLACE_INVALID_HOURS');
    const badDate = validateHolidays([{ date: '08-11-2026', label: null }]);
    expect(badDate.ok).toBe(false);
  });

  it('knows IANA zones', () => {
    expect(validateTimezone(IST)).toEqual({ ok: true, value: IST });
    const bad = validateTimezone('Mars/Olympus_Mons');
    expect(!bad.ok && bad.error.code).toBe('MARKETPLACE_INVALID_TIMEZONE');
  });
});
