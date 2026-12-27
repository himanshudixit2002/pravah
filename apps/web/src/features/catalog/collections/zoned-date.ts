/**
 * Collection windows are chosen as calendar days in the organization's time zone (a collection
 * "from 1 Nov to 7 Nov" starts at midnight in Kolkata, not in the browser's zone). These helpers
 * convert between such days and instants without a date library.
 */
export interface CalendarDay {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

function partsIn(instant: number, timeZone: string): CalendarDay & { hour: number; minute: number; second: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(instant));
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

/** The zone's UTC offset in milliseconds at an instant (IST: +5:30). */
function offsetAt(instant: number, timeZone: string): number {
  const wall = partsIn(instant, timeZone);
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** The instant a calendar day starts in a time zone, as an ISO string. */
export function startOfDayIn(day: CalendarDay, timeZone: string): string {
  const guess = Date.UTC(day.year, day.month - 1, day.day);
  // twice, so a day that starts just after a daylight-saving change still lands on midnight
  const first = guess - offsetAt(guess, timeZone);
  const second = guess - offsetAt(first, timeZone);
  return new Date(second).toISOString();
}

/** The calendar day an instant falls on in a time zone. */
export function dayIn(instant: string, timeZone: string): CalendarDay {
  const { year, month, day } = partsIn(Date.parse(instant), timeZone);
  return { year, month, day };
}

/** The day after (handles month and year ends). */
export function nextDay(day: CalendarDay): CalendarDay {
  const date = new Date(Date.UTC(day.year, day.month - 1, day.day + 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

export function previousDay(day: CalendarDay): CalendarDay {
  const date = new Date(Date.UTC(day.year, day.month - 1, day.day - 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/** A date picker's value (local midnight of the chosen day) as a calendar day, and back. */
export function dayOfPickerDate(date: Date): CalendarDay {
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}

export function pickerDateOf(day: CalendarDay): Date {
  return new Date(day.year, day.month - 1, day.day);
}
