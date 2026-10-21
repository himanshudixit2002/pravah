import { describe, expect, it } from 'vitest';
import { formatRelativeTime, type RelativeTimeStrings } from './relative-time';

describe('formatRelativeTime', () => {
  const now = Date.UTC(2026, 5, 15, 12, 0, 0);
  const minutes = (n: number) => now - n * 60_000;

  it('covers every bucket in the past', () => {
    expect(formatRelativeTime(now - 10_000, now)).toBe('just now');
    expect(formatRelativeTime(now - 50_000, now)).toBe('50 seconds ago');
    expect(formatRelativeTime(minutes(1), now)).toBe('1 minute ago');
    expect(formatRelativeTime(minutes(5), now)).toBe('5 minutes ago');
    expect(formatRelativeTime(minutes(60 * 3), now)).toBe('3 hours ago');
    expect(formatRelativeTime(minutes(60 * 24 * 2), now)).toBe('2 days ago');
    expect(formatRelativeTime(minutes(60 * 24 * 14), now)).toBe('2 weeks ago');
    expect(formatRelativeTime(minutes(60 * 24 * 60), now)).toBe('2 months ago');
    expect(formatRelativeTime(minutes(60 * 24 * 800), now)).toBe('2 years ago');
  });

  it('handles the future and ISO input', () => {
    expect(formatRelativeTime(now + 2 * 3_600_000, now)).toBe('in 2 hours');
    expect(formatRelativeTime('2026-06-15T12:30:00.000Z', new Date(now))).toBe('in 30 minutes');
  });

  it('uses injected strings', () => {
    const hi: RelativeTimeStrings = {
      justNow: 'abhi',
      seconds: (n) => `${n} sec`,
      minutes: (n) => `${n} min`,
      hours: (n) => `${n} ghante`,
      days: (n) => `${n} din`,
      weeks: (n) => `${n} hafte`,
      months: (n) => `${n} mahine`,
      years: (n) => `${n} saal`,
      past: (l) => `${l} pehle`,
      future: (l) => `${l} mein`,
    };
    expect(formatRelativeTime(minutes(5), now, { strings: hi })).toBe('5 min pehle');
    expect(formatRelativeTime(now, now, { strings: hi })).toBe('abhi');
  });
});
