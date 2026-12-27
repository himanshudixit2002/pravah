import { describe, expect, it } from 'vitest';
import {
  formatDate,
  formatDateTime,
  formatLongDate,
  formatNumber,
  formatRelative,
  formatTime,
  yearIn,
} from './format';

describe('date formatting', () => {
  it('formats in Asia/Kolkata by default, crossing midnight correctly', () => {
    // 20:00 UTC is 01:30 the next day in IST.
    expect(formatDate('2026-10-26T20:00:00Z')).toBe('27 Oct 2026');
    expect(formatDate('2026-10-26T20:00:00Z', { timeZone: 'UTC' })).toBe('26 Oct 2026');
  });

  it('formats date-times and times', () => {
    expect(formatDateTime('2026-10-26T12:00:00Z')).toMatch(/^26 Oct 2026, 5:30\s?pm$/i);
    expect(formatTime('2026-10-26T12:00:00Z')).toMatch(/^5:30\s?pm$/i);
    expect(formatLongDate('2026-10-26T12:00:00Z')).toContain('October');
  });

  it('formats Hindi with Devanagari month names', () => {
    expect(formatDate('2026-10-26T06:00:00Z', { locale: 'hi-IN' })).toMatch(/[ऀ-ॿ]/);
  });

  it('rejects invalid dates loudly instead of printing "Invalid Date"', () => {
    expect(() => formatDate('not a date')).toThrow(RangeError);
  });

  it('knows the year in the business time zone', () => {
    expect(yearIn('2026-12-31T19:00:00Z')).toBe(2027);
    expect(yearIn('2026-12-31T19:00:00Z', 'UTC')).toBe(2026);
  });
});

describe('formatRelative', () => {
  const now = '2026-10-26T12:00:00Z';
  it('picks a sensible unit and wording', () => {
    expect(formatRelative('2026-10-26T11:55:00Z', { now })).toBe('5 minutes ago');
    expect(formatRelative('2026-10-25T12:00:00Z', { now })).toBe('yesterday');
    expect(formatRelative('2026-10-29T12:00:00Z', { now })).toBe('in 3 days');
    expect(formatRelative('2024-10-26T12:00:00Z', { now })).toBe('2 years ago');
  });
});

describe('formatNumber', () => {
  it('uses lakh/crore grouping for Indian locales and western grouping otherwise', () => {
    expect(formatNumber(100000)).toBe('1,00,000');
    expect(formatNumber(123456789n, { locale: 'hi-IN' })).toBe('12,34,56,789');
    expect(formatNumber(-1234567, { locale: 'en-US' })).toBe('-1,234,567');
    expect(formatNumber(999)).toBe('999');
  });
});
