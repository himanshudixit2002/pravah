import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  compareIsoDates,
  daysBetween,
  daysInMonth,
  endOfMonth,
  isWithin,
  isoDate,
  isoDateToDate,
  maxIsoDate,
  minIsoDate,
  monthsSpanned,
  parseIsoDate,
  partsOf,
  startOfMonth,
  toIsoDate,
} from './dates';

describe('dates', () => {
  it('parses only real calendar dates', () => {
    expect(parseIsoDate('2026-02-29')).toBeNull();
    expect(parseIsoDate('2024-02-29')).toBe('2024-02-29');
    expect(parseIsoDate('2026-13-01')).toBeNull();
    expect(parseIsoDate(20260101)).toBeNull();
    expect(() => isoDate('nope')).toThrow(RangeError);
  });

  it('does arithmetic without time zones', () => {
    expect(addDays(isoDate('2026-03-31'), 1)).toBe('2026-04-01');
    expect(addDays(isoDate('2026-01-01'), -1)).toBe('2025-12-31');
    expect(addMonths(isoDate('2026-01-31'), 1)).toBe('2026-02-28');
    expect(addMonths(isoDate('2026-11-15'), 3)).toBe('2027-02-15');
    expect(addMonths(isoDate('2026-03-15'), -3)).toBe('2025-12-15');
    expect(startOfMonth(isoDate('2026-04-17'))).toBe('2026-04-01');
    expect(endOfMonth(isoDate('2024-02-10'))).toBe('2024-02-29');
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysBetween(isoDate('2026-04-01'), isoDate('2026-05-01'))).toBe(30);
    expect(monthsSpanned(isoDate('2026-04-01'), isoDate('2027-03-31'))).toBe(12);
    expect(compareIsoDates(isoDate('2026-01-01'), isoDate('2026-01-02'))).toBe(-1);
    expect(compareIsoDates(isoDate('2026-01-02'), isoDate('2026-01-02'))).toBe(0);
    expect(compareIsoDates(isoDate('2026-01-03'), isoDate('2026-01-02'))).toBe(1);
    expect(isWithin(isoDate('2026-01-02'), isoDate('2026-01-01'), isoDate('2026-01-03'))).toBe(
      true,
    );
    expect(minIsoDate(isoDate('2026-01-01'), isoDate('2026-02-01'))).toBe('2026-01-01');
    expect(maxIsoDate(isoDate('2026-01-01'), isoDate('2026-02-01'))).toBe('2026-02-01');
    expect(partsOf(isoDate('2026-04-17'))).toEqual({ year: 2026, month: 4, day: 17 });
    expect(isoDateToDate(isoDate('2026-04-17')).toISOString()).toBe('2026-04-17T00:00:00.000Z');
  });

  it('converts instants to the organisation calendar date', () => {
    // 2026-03-31 20:30 UTC is already 1 April in Kolkata.
    expect(toIsoDate(new Date('2026-03-31T20:30:00.000Z'))).toBe('2026-04-01');
    expect(toIsoDate(new Date('2026-03-31T20:30:00.000Z'), 'UTC')).toBe('2026-03-31');
    expect(toIsoDate(new Date('2026-03-31T20:30:00.000Z'), 'Not/AZone')).toBe('2026-03-31');
  });
});
