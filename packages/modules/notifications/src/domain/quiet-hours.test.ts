import { FixedClock } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  isWithinQuietHours,
  parseTimeOfDay,
  quietHoursEnd,
  validateQuietHours,
  validateTimezone,
} from './quiet-hours';
import {
  addLocalDays,
  formatDate,
  formatDateTime,
  formatTime,
  isValidTimezone,
  localDateTime,
  timezoneOffsetMs,
  zonedTimeToUtc,
} from './time';

const IST = 'Asia/Kolkata';
const night = { start: '22:00', end: '07:00' };

describe('parseTimeOfDay / validation', () => {
  it('parses HH:MM and rejects everything else', () => {
    expect(parseTimeOfDay('00:00')).toBe(0);
    expect(parseTimeOfDay('07:30')).toBe(450);
    expect(parseTimeOfDay('23:59')).toBe(1439);
    expect(parseTimeOfDay('24:00')).toBeNull();
    expect(parseTimeOfDay('7:30')).toBeNull();
    expect(parseTimeOfDay('07:60')).toBeNull();
    expect(parseTimeOfDay('')).toBeNull();
  });

  it('validates quiet hours', () => {
    expect(validateQuietHours(night)).toEqual({ ok: true, value: night });
    expect(validateQuietHours({ start: '22:00', end: '22:00' }).ok).toBe(false);
    const bad = validateQuietHours({ start: 'late', end: '07:00' });
    expect(!bad.ok && bad.error.code).toBe('NOTIFICATION_QUIET_HOURS_INVALID');
  });

  it('validates time zones', () => {
    expect(validateTimezone(IST).ok).toBe(true);
    expect(validateTimezone('Europe/London').ok).toBe(true);
    const bad = validateTimezone('Mars/Olympus');
    expect(!bad.ok && bad.error.code).toBe('NOTIFICATION_TIMEZONE_INVALID');
    expect(isValidTimezone(' Asia/Kolkata')).toBe(false);
    expect(isValidTimezone('')).toBe(false);
  });
});

describe('quiet hours across the IST boundary', () => {
  it('knows 22:30 IST is inside and 21:59 IST is outside a 22:00-07:00 window', () => {
    const clock = new FixedClock('2026-04-01T17:00:00.000Z'); // 22:30 IST
    expect(isWithinQuietHours(clock.now(), night, IST)).toBe(true);
    clock.set('2026-04-01T16:29:00.000Z'); // 21:59 IST
    expect(isWithinQuietHours(clock.now(), night, IST)).toBe(false);
    clock.set('2026-04-01T16:30:00.000Z'); // 22:00 IST exactly
    expect(isWithinQuietHours(clock.now(), night, IST)).toBe(true);
  });

  it('treats the IST midnight correctly even though it is 18:30 UTC', () => {
    const midnight = new Date('2026-04-01T18:30:00.000Z'); // 00:00 IST on 2 Apr
    expect(isWithinQuietHours(midnight, night, IST)).toBe(true);
    expect(isWithinQuietHours(midnight, night, 'UTC')).toBe(false);
    expect(localDateTime(midnight, IST)).toEqual({
      year: 2026,
      month: 4,
      day: 2,
      hour: 0,
      minute: 0,
      second: 0,
    });
  });

  it('defers to 07:00 IST the next day when the window crosses midnight', () => {
    const lateEvening = new Date('2026-04-01T17:00:00.000Z'); // 22:30 IST 1 Apr
    expect(quietHoursEnd(lateEvening, night, IST)?.toISOString()).toBe('2026-04-02T01:30:00.000Z');
    const earlyMorning = new Date('2026-04-01T23:00:00.000Z'); // 04:30 IST 2 Apr
    expect(quietHoursEnd(earlyMorning, night, IST)?.toISOString()).toBe('2026-04-02T01:30:00.000Z');
    const sevenSharp = new Date('2026-04-02T01:30:00.000Z'); // 07:00 IST
    expect(quietHoursEnd(sevenSharp, night, IST)).toBeNull();
  });

  it('handles a daytime window that does not cross midnight', () => {
    const lunch = { start: '13:00', end: '15:00' };
    const at14 = new Date('2026-04-01T08:30:00.000Z'); // 14:00 IST
    expect(quietHoursEnd(at14, lunch, IST)?.toISOString()).toBe('2026-04-01T09:30:00.000Z');
    expect(quietHoursEnd(new Date('2026-04-01T10:00:00.000Z'), lunch, IST)).toBeNull();
  });

  it('rolls over month ends', () => {
    const lastNight = new Date('2026-04-30T18:00:00.000Z'); // 23:30 IST 30 Apr
    expect(quietHoursEnd(lastNight, night, IST)?.toISOString()).toBe('2026-05-01T01:30:00.000Z');
  });

  it('is a no-op for a degenerate window', () => {
    expect(isWithinQuietHours(new Date(), { start: '09:00', end: '09:00' }, IST)).toBe(false);
    expect(isWithinQuietHours(new Date(), { start: 'x', end: '09:00' }, IST)).toBe(false);
  });

  it('works in a DST zone too', () => {
    const london = 'Europe/London';
    const summer = new Date('2026-07-01T22:30:00.000Z'); // 23:30 BST
    expect(quietHoursEnd(summer, night, london)?.toISOString()).toBe('2026-07-02T06:00:00.000Z');
    expect(timezoneOffsetMs(summer, london)).toBe(3_600_000);
    expect(timezoneOffsetMs(new Date('2026-01-01T12:00:00.000Z'), london)).toBe(0);
  });
});

describe('time helpers', () => {
  it('converts local parts to instants and back', () => {
    const local = { year: 2026, month: 4, day: 2, hour: 7, minute: 0, second: 0 };
    expect(zonedTimeToUtc(local, IST).toISOString()).toBe('2026-04-02T01:30:00.000Z');
    expect(localDateTime(new Date('2026-04-02T01:30:00.000Z'), IST)).toEqual(local);
    expect(timezoneOffsetMs(new Date('2026-04-02T01:30:00.000Z'), IST)).toBe(19_800_000);
  });

  it('adds days with rollover', () => {
    expect(
      addLocalDays({ year: 2026, month: 12, day: 31, hour: 1, minute: 2, second: 3 }, 1),
    ).toEqual({
      year: 2027,
      month: 1,
      day: 1,
      hour: 1,
      minute: 2,
      second: 3,
    });
  });

  it('formats dates and times in both locales deterministically', () => {
    const at = new Date('2026-04-12T14:00:00.000Z'); // 19:30 IST
    expect(formatDate(at, 'en-IN')).toBe('12 Apr 2026');
    expect(formatDate(at, 'hi-IN')).toBe('12 अप्रैल 2026');
    expect(formatTime(at, 'en-IN')).toBe('7:30 pm');
    expect(formatTime(at, 'hi-IN')).toBe('शाम 7:30');
    expect(formatDateTime(at, 'en-IN')).toBe('12 Apr 2026, 7:30 pm');
    expect(formatTime(new Date('2026-04-12T18:30:00.000Z'), 'en-IN')).toBe('12:00 am');
    expect(formatTime(new Date('2026-04-12T06:30:00.000Z'), 'hi-IN')).toBe('दोपहर 12:00');
    expect(formatTime(new Date('2026-04-12T03:00:00.000Z'), 'hi-IN')).toBe('सुबह 8:30');
    expect(formatTime(new Date('2026-04-12T16:00:00.000Z'), 'hi-IN')).toBe('रात 9:30');
    expect(formatDate(at, 'en-IN', 'UTC')).toBe('12 Apr 2026');
    expect(formatTime(at, 'en-IN', 'UTC')).toBe('2:00 pm');
  });
});
