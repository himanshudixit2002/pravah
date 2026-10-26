import { describe, expect, it } from 'vitest';
import { documentNumber, lineValue, minQuantity, sumQuantities } from './amounts';
import {
  addDays,
  addMonths,
  fiscalYearOf,
  isIsoDate,
  isoDate,
  localDateOf,
  startOfLocalDay,
  wholeDaysBetween,
} from './dates';
import { inr, qty } from './testing/fixtures';

describe('calendar dates', () => {
  it('recognises real dates only', () => {
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('26-01-01')).toBe(false);
    expect(isIsoDate(20260101)).toBe(false);
  });

  it('adds days and months with month-end clamping', () => {
    expect(addDays(isoDate('2026-02-27'), 3)).toBe('2026-03-02');
    expect(addDays(isoDate('2026-01-01'), -1)).toBe('2025-12-31');
    expect(addMonths(isoDate('2026-01-31'), 1)).toBe('2026-02-28');
    expect(addMonths(isoDate('2026-01-31'), 13)).toBe('2027-02-28');
    expect(addMonths(isoDate('2026-03-15'), -3)).toBe('2025-12-15');
  });

  it('labels Indian fiscal years from April', () => {
    expect(fiscalYearOf(isoDate('2026-04-01'))).toBe('2026-27');
    expect(fiscalYearOf(isoDate('2026-03-31'))).toBe('2025-26');
    expect(fiscalYearOf(isoDate('2099-12-31'))).toBe('2099-00');
    expect(fiscalYearOf(isoDate('2026-01-15'), 1)).toBe('2026-27');
  });

  it('converts between instants and calendar days in a time zone', () => {
    const lateNightUtc = new Date('2026-03-31T20:00:00.000Z');
    expect(localDateOf(lateNightUtc, 'Asia/Kolkata')).toBe('2026-04-01');
    expect(localDateOf(lateNightUtc, 'UTC')).toBe('2026-03-31');
    expect(startOfLocalDay(isoDate('2026-04-01'), 'Asia/Kolkata').toISOString()).toBe(
      '2026-03-31T18:30:00.000Z',
    );
    expect(startOfLocalDay(isoDate('2026-07-01'), 'America/New_York').toISOString()).toBe(
      '2026-07-01T04:00:00.000Z',
    );
    expect(startOfLocalDay(isoDate('2026-01-01'), 'Not/AZone').toISOString()).toBe(
      '2026-01-01T00:00:00.000Z',
    );
    expect(localDateOf(lateNightUtc, 'Not/AZone')).toBe('2026-03-31');
  });

  it('counts whole days between instants', () => {
    const from = new Date('2026-04-01T10:00:00.000Z');
    expect(wholeDaysBetween(from, new Date('2026-04-03T09:59:59.000Z'))).toBe(1);
    expect(wholeDaysBetween(from, new Date('2026-03-31T10:00:00.000Z'))).toBe(-1);
  });
});

describe('amounts and numbering', () => {
  it('values a quantity at a unit cost rounding half up to the paisa', () => {
    expect(lineValue(inr('10.01'), qty('0.5')).amount).toBe(501n);
    expect(lineValue(inr('0.03'), qty('0.5')).amount).toBe(2n);
    expect(lineValue(inr(150), qty(2)).amount).toBe(30_000n);
  });

  it('formats document numbers like the foundation series', () => {
    expect(documentNumber('PO', '2026-27', 7)).toBe('PO/2026-27/0007');
    expect(documentNumber('BILL', '2026-27', 12345)).toBe('BILL/2026-27/12345');
  });

  it('adds and compares quantities', () => {
    expect(sumQuantities([qty(1), qty('0.5')], 'pcs').toDecimalString()).toBe('1.5');
    expect(minQuantity(qty(2), qty(3)).toDecimalString()).toBe('2');
    expect(minQuantity(qty(4), qty(3)).toDecimalString()).toBe('3');
  });
});
