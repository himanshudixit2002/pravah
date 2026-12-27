import { type OpeningHours, type TimeRange } from '@pravah/organizations';

/**
 * Opening hours editing as pure functions over the organizations module's `OpeningHours`:
 * per weekday a list of `HH:MM` ranges (open before close, at most four), plus holiday dates.
 */
export const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Day = (typeof WEEK)[number];

export const MAX_RANGES_PER_DAY = 4;
export const MAX_HOLIDAYS = 60;
const DEFAULT_RANGE: TimeRange = { open: '09:00', close: '21:00' };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** The mutable shape the branch use cases' input schemas accept. */
export interface HoursInput {
  readonly weekly: Partial<Record<Day, { open: string; close: string }[]>>;
  readonly holidays: string[];
}

export function toHoursInput(hours: OpeningHours): HoursInput {
  const weekly: Partial<Record<Day, { open: string; close: string }[]>> = {};
  for (const day of WEEK) {
    const ranges = hours.weekly[day];
    if (ranges && ranges.length > 0) weekly[day] = ranges.map((range) => ({ ...range }));
  }
  return { weekly, holidays: [...hours.holidays] };
}

export function rangesOf(hours: OpeningHours, day: Day): readonly TimeRange[] {
  return hours.weekly[day] ?? [];
}

function withDay(hours: OpeningHours, day: Day, ranges: readonly TimeRange[]): OpeningHours {
  const weekly = { ...hours.weekly };
  if (ranges.length === 0) delete weekly[day];
  else weekly[day] = [...ranges];
  return { ...hours, weekly };
}

/** Opening a closed day starts with 09:00-21:00; closing a day drops its ranges. */
export function setDayOpen(hours: OpeningHours, day: Day, open: boolean): OpeningHours {
  if (!open) return withDay(hours, day, []);
  return rangesOf(hours, day).length > 0 ? hours : withDay(hours, day, [DEFAULT_RANGE]);
}

/** A second shift starts an hour after the last one closes (capped at 23:00-23:59). */
export function addRange(hours: OpeningHours, day: Day): OpeningHours {
  const ranges = rangesOf(hours, day);
  if (ranges.length >= MAX_RANGES_PER_DAY) return hours;
  const last = ranges[ranges.length - 1];
  if (!last) return withDay(hours, day, [DEFAULT_RANGE]);
  const lastClose = Number(last.close.slice(0, 2));
  const start = Math.min(lastClose + 1, 23);
  const end = Math.min(start + 3, 23);
  const next: TimeRange = {
    open: `${String(start).padStart(2, '0')}:00`,
    close: end > start ? `${String(end).padStart(2, '0')}:00` : '23:59',
  };
  return withDay(hours, day, [...ranges, next]);
}

export function updateRange(
  hours: OpeningHours,
  day: Day,
  index: number,
  patch: Partial<TimeRange>,
): OpeningHours {
  return withDay(
    hours,
    day,
    rangesOf(hours, day).map((range, i) => (i === index ? { ...range, ...patch } : range)),
  );
}

export function removeRange(hours: OpeningHours, day: Day, index: number): OpeningHours {
  return withDay(
    hours,
    day,
    rangesOf(hours, day).filter((_, i) => i !== index),
  );
}

/** Applies one day's ranges to every day of the week (closed days included). */
export function copyToAllDays(hours: OpeningHours, from: Day): OpeningHours {
  const ranges = rangesOf(hours, from);
  return WEEK.reduce((next, day) => withDay(next, day, ranges), hours);
}

export function addHoliday(hours: OpeningHours, date: string): OpeningHours {
  if (!ISO_DATE.test(date) || hours.holidays.includes(date)) return hours;
  if (hours.holidays.length >= MAX_HOLIDAYS) return hours;
  return { ...hours, holidays: [...hours.holidays, date].sort() };
}

export function removeHoliday(hours: OpeningHours, date: string): OpeningHours {
  return { ...hours, holidays: hours.holidays.filter((holiday) => holiday !== date) };
}

export interface HoursIssue {
  readonly day: Day;
  readonly index: number;
  readonly code: 'TIME_INVALID' | 'TIME_RANGE_INVALID' | 'TIME_RANGES_OVERLAP';
}

/** What the module would refuse, found before saving so the editor can point at the row. */
export function hoursIssues(hours: OpeningHours): HoursIssue[] {
  const issues: HoursIssue[] = [];
  for (const day of WEEK) {
    const ranges = rangesOf(hours, day);
    ranges.forEach((range, index) => {
      if (!TIME.test(range.open) || !TIME.test(range.close)) {
        issues.push({ day, index, code: 'TIME_INVALID' });
      } else if (range.open >= range.close) {
        issues.push({ day, index, code: 'TIME_RANGE_INVALID' });
      } else if (ranges.some((other, j) => j < index && other.open < range.close && range.open < other.close)) {
        issues.push({ day, index, code: 'TIME_RANGES_OVERLAP' });
      }
    });
  }
  return issues;
}
