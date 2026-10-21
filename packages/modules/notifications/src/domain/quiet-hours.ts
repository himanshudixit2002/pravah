import { DEFAULT_TIMEZONE, err, ok, type Result } from '@pravah/kernel';
import { NotificationErrors } from './errors';
import { addLocalDays, isValidTimezone, localDateTime, zonedTimeToUtc } from './time';

/** A daily window during which nothing non-urgent is pushed. Times are `HH:MM` wall-clock in the user's zone. */
export interface QuietHours {
  readonly start: string;
  readonly end: string;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Minutes since local midnight, or null when the text is not `HH:MM`. */
export function parseTimeOfDay(text: string): number | null {
  if (!TIME_PATTERN.test(text)) return null;
  const [h = '0', m = '0'] = text.split(':');
  return Number(h) * 60 + Number(m);
}

export function validateQuietHours(input: QuietHours): Result<QuietHours> {
  const start = parseTimeOfDay(input.start);
  const end = parseTimeOfDay(input.end);
  if (start === null || end === null) {
    return err(NotificationErrors.InvalidQuietHours({ start: input.start, end: input.end }));
  }
  if (start === end) {
    return err(
      NotificationErrors.InvalidQuietHours(
        { start: input.start, end: input.end },
        'Quiet hours cannot start and end at the same time',
      ),
    );
  }
  return ok({ start: input.start, end: input.end });
}

export function validateTimezone(timezone: string): Result<string> {
  return isValidTimezone(timezone)
    ? ok(timezone)
    : err(NotificationErrors.InvalidTimezone({ timezone }));
}

/** True when `now` falls inside the window, which may cross midnight (22:00 to 07:00). */
export function isWithinQuietHours(
  now: Date,
  quietHours: QuietHours,
  timezone: string = DEFAULT_TIMEZONE,
): boolean {
  const start = parseTimeOfDay(quietHours.start);
  const end = parseTimeOfDay(quietHours.end);
  if (start === null || end === null || start === end) return false;
  const local = localDateTime(now, timezone);
  const minutes = local.hour * 60 + local.minute;
  return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

/**
 * The instant the current quiet window ends, or null when `now` is outside it. Notifications deferred by
 * quiet hours get this as their `scheduledFor`.
 */
export function quietHoursEnd(
  now: Date,
  quietHours: QuietHours,
  timezone: string = DEFAULT_TIMEZONE,
): Date | null {
  if (!isWithinQuietHours(now, quietHours, timezone)) return null;
  const start = parseTimeOfDay(quietHours.start) ?? 0;
  const end = parseTimeOfDay(quietHours.end) ?? 0;
  const local = localDateTime(now, timezone);
  const minutes = local.hour * 60 + local.minute;
  // Crossing midnight and still before it: the window ends tomorrow.
  const endsTomorrow = start > end && minutes >= start;
  const endDay = endsTomorrow ? addLocalDays(local, 1) : local;
  return zonedTimeToUtc(
    { ...endDay, hour: Math.floor(end / 60), minute: end % 60, second: 0 },
    timezone,
  );
}
