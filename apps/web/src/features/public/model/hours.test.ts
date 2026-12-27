import { describe, expect, it } from 'vitest';
import { formatClock, formatRange, hasHours, weekRows, weekdayIn, weekdayName } from './hours';

describe('opening hours display', () => {
  it('formats 24-hour times for the locale', () => {
    expect(formatClock('09:30', 'en-IN')).toMatch(/^9:30\s?am$/i);
    expect(formatClock('21:00', 'en-IN')).toMatch(/^9:00\s?pm$/i);
    expect(formatClock('24:00', 'en-IN')).toMatch(/^12:00\s?am$/i);
    expect(formatClock('bad', 'en-IN')).toBe('bad');
  });

  it('formats a range with an en dash', () => {
    expect(formatRange({ open: '08:00', close: '22:00' }, 'en-IN')).toMatch(/^8:00\s?am – 10:00\s?pm$/i);
  });

  it('names weekdays in the visitor language', () => {
    expect(weekdayName('mon', 'en-IN')).toBe('Monday');
    expect(weekdayName('sun', 'en-IN', 'short')).toBe('Sun');
    expect(weekdayName('mon', 'hi-IN')).toBe('सोमवार');
  });

  it('finds the weekday in the business time zone', () => {
    // 20:00 UTC on Monday is already 01:30 on Tuesday in India.
    expect(weekdayIn(new Date('2026-10-26T20:00:00Z'), 'Asia/Kolkata')).toBe('tue');
    expect(weekdayIn(new Date('2026-10-26T20:00:00Z'), 'UTC')).toBe('mon');
  });

  it('lists the week from Monday with today flagged and closed days empty', () => {
    const rows = weekRows({ mon: [{ open: '09:00', close: '18:00' }] }, 'tue');
    expect(rows.map((row) => row.day)).toEqual(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
    expect(rows[0]?.ranges).toHaveLength(1);
    expect(rows[1]).toEqual({ day: 'tue', ranges: [], isToday: true });
  });

  it('knows when a business publishes no hours', () => {
    expect(hasHours({})).toBe(false);
    expect(hasHours({ sat: [] })).toBe(false);
    expect(hasHours({ sat: [{ open: '10:00', close: '14:00' }] })).toBe(true);
  });
});
