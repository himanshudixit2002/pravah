import { describe, expect, it } from 'vitest';
import {
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  countdownParts,
  formatCountdown,
  msUntilNextSecond,
  toEpochMs,
} from './countdown';

describe('countdown', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);

  it('splits remaining time into units', () => {
    const target = now + MS_PER_DAY + 2 * MS_PER_HOUR + 3 * MS_PER_MINUTE + 4000;
    expect(countdownParts(target, now)).toEqual({
      totalMs: target - now,
      days: 1,
      hours: 2,
      minutes: 3,
      seconds: 4,
      expired: false,
    });
  });

  it('rounds partial seconds up so the display never shows 0 early', () => {
    expect(countdownParts(now + 1500, now).seconds).toBe(2);
  });

  it('is expired at or after the target', () => {
    expect(countdownParts(now, now).expired).toBe(true);
    expect(countdownParts(now - 10, now)).toMatchObject({ totalMs: 0, expired: true });
  });

  it('formats with and without days', () => {
    const parts = countdownParts(
      now + MS_PER_DAY + 2 * MS_PER_HOUR + 3 * MS_PER_MINUTE + 4000,
      now,
    );
    expect(formatCountdown(parts)).toBe('1d 02:03:04');
    expect(formatCountdown(parts, { showDays: false })).toBe('26:03:04');
    const short = countdownParts(now + 3 * MS_PER_MINUTE + 4000, now);
    expect(formatCountdown(short)).toBe('00:03:04');
    expect(formatCountdown(short, { alwaysShowHours: false })).toBe('03:04');
  });

  it('parses inputs and aligns ticks', () => {
    expect(toEpochMs(new Date(now))).toBe(now);
    expect(toEpochMs('2026-01-01T12:00:00.000Z')).toBe(now);
    expect(toEpochMs('not a date')).toBe(0);
    expect(msUntilNextSecond(now + 250)).toBe(750);
    expect(msUntilNextSecond(now)).toBe(1000);
  });
});
