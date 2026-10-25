import { DEFAULT_TIMEZONE, type Brand } from '@pravah/kernel';

/**
 * A calendar date (`YYYY-MM-DD`) with no time or zone: journal dates, period bounds and fiscal years
 * are calendar concepts, so they never travel as instants.
 */
export type IsoDate = Brand<string, 'IsoDate'>;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseIsoDate(value: unknown): IsoDate | null {
  if (typeof value !== 'string') return null;
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return value as IsoDate;
}

/** Throws on invalid input; for constants and tests. */
export function isoDate(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (parsed === null) throw new RangeError(`Invalid ISO date: ${value}`);
  return parsed;
}

function pad(n: number): string {
  return n.toString().padStart(2, '0');
}

export function isoDateFromParts(year: number, month: number, day: number): IsoDate {
  return isoDate(`${year.toString().padStart(4, '0')}-${pad(month)}-${pad(day)}`);
}

/** The calendar date of an instant in the organization's zone (India by default). */
export function toIsoDate(instant: Date, timeZone: string = DEFAULT_TIMEZONE): IsoDate {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(instant);
    const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
    return isoDateFromParts(get('year'), get('month'), get('day'));
  } catch {
    // Engines without zone data fall back to UTC rather than failing to post.
    return isoDateFromParts(
      instant.getUTCFullYear(),
      instant.getUTCMonth() + 1,
      instant.getUTCDate(),
    );
  }
}

export interface DateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

export function partsOf(date: IsoDate): DateParts {
  return {
    year: Number(date.slice(0, 4)),
    month: Number(date.slice(5, 7)),
    day: Number(date.slice(8, 10)),
  };
}

/** UTC midnight of the calendar date; for arithmetic only. */
export function isoDateToDate(date: IsoDate): Date {
  const { year, month, day } = partsOf(date);
  return new Date(Date.UTC(year, month - 1, day));
}

export function compareIsoDates(a: IsoDate, b: IsoDate): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function isWithin(date: IsoDate, start: IsoDate, end: IsoDate): boolean {
  return date >= start && date <= end;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const d = isoDateToDate(date);
  d.setUTCDate(d.getUTCDate() + days);
  return isoDateFromParts(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Adds months, clamping the day to the target month's length (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date: IsoDate, months: number): IsoDate {
  const { year, month, day } = partsOf(date);
  const index = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(index / 12);
  const targetMonth = (index % 12) + 1;
  return isoDateFromParts(
    targetYear,
    targetMonth,
    Math.min(day, daysInMonth(targetYear, targetMonth)),
  );
}

export function startOfMonth(date: IsoDate): IsoDate {
  const { year, month } = partsOf(date);
  return isoDateFromParts(year, month, 1);
}

export function endOfMonth(date: IsoDate): IsoDate {
  const { year, month } = partsOf(date);
  return isoDateFromParts(year, month, daysInMonth(year, month));
}

/** Whole days from `a` to `b` (positive when `b` is later). */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return Math.round((isoDateToDate(b).getTime() - isoDateToDate(a).getTime()) / 86_400_000);
}

/** Calendar months from the month of `a` to the month of `b`, inclusive of both. */
export function monthsSpanned(a: IsoDate, b: IsoDate): number {
  const pa = partsOf(a);
  const pb = partsOf(b);
  return (pb.year - pa.year) * 12 + (pb.month - pa.month) + 1;
}

export function minIsoDate(a: IsoDate, b: IsoDate): IsoDate {
  return a <= b ? a : b;
}

export function maxIsoDate(a: IsoDate, b: IsoDate): IsoDate {
  return a >= b ? a : b;
}
