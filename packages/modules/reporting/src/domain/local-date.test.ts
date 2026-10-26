import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  daysBetween,
  eachDay,
  endOfMonth,
  fiscalYearStart,
  isValidTimeZone,
  localDate,
  parseLocalDate,
  startOfMonth,
  startOfQuarter,
  startOfWeek,
  toLocalDate,
  unsafeLocalDate,
  weekdayOf,
  zonedInstant,
} from './local-date';

const d = unsafeLocalDate;

describe('LocalDate parsing', () => {
  it('accepts real calendar dates only', () => {
    expect(parseLocalDate('2026-02-28')).toBe('2026-02-28');
    expect(parseLocalDate('2028-02-29')).toBe('2028-02-29');
    expect(parseLocalDate('2026-02-29')).toBeNull();
    expect(parseLocalDate('2026-13-01')).toBeNull();
    expect(parseLocalDate('2026-1-01')).toBeNull();
    expect(parseLocalDate(20260101)).toBeNull();
    expect(() => unsafeLocalDate('nope')).toThrow(RangeError);
    expect(localDate(2026, 4, 1)).toBe('2026-04-01');
  });
});

describe('LocalDate arithmetic', () => {
  it('adds days across month and year ends', () => {
    expect(addDays(d('2026-12-31'), 1)).toBe('2027-01-01');
    expect(addDays(d('2026-03-01'), -1)).toBe('2026-02-28');
    expect(daysBetween(d('2026-04-01'), d('2026-10-26'))).toBe(208);
    expect(daysBetween(d('2026-10-26'), d('2026-10-20'))).toBe(-6);
  });

  it('adds months clamping to the shorter month', () => {
    expect(addMonths(d('2026-03-31'), -1)).toBe('2026-02-28');
    expect(addMonths(d('2028-03-31'), -1)).toBe('2028-02-29');
    expect(addMonths(d('2026-11-15'), 3)).toBe('2027-02-15');
    expect(addMonths(d('2026-01-15'), -13)).toBe('2024-12-15');
  });

  it('finds weekdays and period starts', () => {
    expect(weekdayOf(d('2026-10-26'))).toBe(1);
    expect(weekdayOf(d('2026-10-25'))).toBe(0);
    expect(startOfWeek(d('2026-10-25'))).toBe('2026-10-19');
    expect(startOfWeek(d('2026-10-26'))).toBe('2026-10-26');
    expect(startOfMonth(d('2026-10-26'))).toBe('2026-10-01');
    expect(endOfMonth(d('2026-02-10'))).toBe('2026-02-28');
    expect(startOfQuarter(d('2026-12-31'))).toBe('2026-10-01');
    expect(startOfQuarter(d('2026-04-01'))).toBe('2026-04-01');
    expect(fiscalYearStart(d('2026-03-31'))).toBe('2025-04-01');
    expect(fiscalYearStart(d('2026-04-01'))).toBe('2026-04-01');
    expect(fiscalYearStart(d('2026-03-31'), 1)).toBe('2026-01-01');
  });

  it('lists every day of a range', () => {
    expect(eachDay(d('2026-02-27'), d('2026-03-02'))).toEqual([
      '2026-02-27',
      '2026-02-28',
      '2026-03-01',
      '2026-03-02',
    ]);
    expect(eachDay(d('2026-03-02'), d('2026-03-01'))).toEqual([]);
  });
});

describe('time zones', () => {
  it('buckets an instant by its local day', () => {
    expect(toLocalDate(new Date('2026-03-31T18:29:59Z'), 'Asia/Kolkata')).toBe('2026-03-31');
    expect(toLocalDate(new Date('2026-03-31T18:30:00Z'), 'Asia/Kolkata')).toBe('2026-04-01');
    expect(toLocalDate(new Date('2026-04-01T02:00:00Z'), 'America/New_York')).toBe('2026-03-31');
  });

  it('converts a wall-clock time to an instant, daylight saving included', () => {
    expect(zonedInstant(d('2026-04-01'), 9, 0, 'Asia/Kolkata').toISOString()).toBe(
      '2026-04-01T03:30:00.000Z',
    );
    expect(zonedInstant(d('2026-01-15'), 9, 0, 'America/New_York').toISOString()).toBe(
      '2026-01-15T14:00:00.000Z',
    );
    expect(zonedInstant(d('2026-07-01'), 9, 0, 'America/New_York').toISOString()).toBe(
      '2026-07-01T13:00:00.000Z',
    );
  });

  it('validates zone names', () => {
    expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
  });
});
