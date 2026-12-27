import { WEEKDAYS, type TimeRange, type Weekday, type WeeklyHours } from './types';

/**
 * Opening hours for display. Whether a business is open right now is computed by the marketplace
 * module (it knows holidays and the business's time zone); these helpers only format the week.
 */

const TIME = /^([01]\d|2[0-4]):([0-5]\d)$/;
/** 1 January 2024 was a Monday: day `i` of the week is `MONDAY_UTC + i` days. */
const MONDAY_UTC = Date.UTC(2024, 0, 1);
const DAY_MS = 86_400_000;

function minutesOf(value: string): number | null {
  const match = TIME.exec(value);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes <= 24 * 60 ? minutes : null;
}

/** "9:30 am" (en-IN) / "9:30 am" (hi-IN digits stay Latin); `24:00` reads as midnight. */
export function formatClock(value: string, locale: string): string {
  const minutes = minutesOf(value);
  if (minutes === null) return value;
  const instant = Date.UTC(2024, 0, 1, Math.floor(minutes / 60) % 24, minutes % 60);
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(instant);
}

/** "9:00 am – 9:00 pm". */
export function formatRange(range: TimeRange, locale: string): string {
  return `${formatClock(range.open, locale)} – ${formatClock(range.close, locale)}`;
}

/** Localised weekday name ("Monday", "सोमवार"). */
export function weekdayName(day: Weekday, locale: string, style: 'long' | 'short' = 'long'): string {
  const offset = WEEKDAYS.indexOf(day);
  return new Intl.DateTimeFormat(locale, { weekday: style, timeZone: 'UTC' }).format(MONDAY_UTC + offset * DAY_MS);
}

/** The weekday of an instant in a time zone (a business in IST is already on Tuesday at 23:00 UTC Monday). */
export function weekdayIn(instant: Date, timeZone: string): Weekday {
  const name = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone }).format(instant).toLowerCase();
  return WEEKDAYS.find((day) => name.startsWith(day)) ?? 'mon';
}

export interface WeekRow {
  readonly day: Weekday;
  readonly ranges: readonly TimeRange[];
  readonly isToday: boolean;
}

/** Monday to Sunday with today's row flagged; closed days have no ranges. */
export function weekRows(hours: WeeklyHours, today: Weekday): WeekRow[] {
  return WEEKDAYS.map((day) => ({ day, ranges: hours[day] ?? [], isToday: day === today }));
}

/** Whether the business publishes any hours at all (otherwise the hours card is hidden). */
export function hasHours(hours: WeeklyHours): boolean {
  return WEEKDAYS.some((day) => (hours[day]?.length ?? 0) > 0);
}
