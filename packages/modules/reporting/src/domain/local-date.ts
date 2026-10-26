import { type Brand } from '@pravah/kernel';

/**
 * A calendar date in the reporting timezone, as `YYYY-MM-DD`. Read models bucket by local day
 * (a sale at 23:30 IST belongs to that IST day, not to the UTC day), so dates travel as strings
 * and arithmetic runs on their UTC midnight, which never shifts with the host timezone.
 */
export type LocalDate = Brand<string, 'LocalDate'>;

const PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

function format(year: number, month: number, day: number): LocalDate {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}` as LocalDate;
}

/** Validates a real calendar date (no 2026-02-30). */
export function parseLocalDate(value: unknown): LocalDate | null {
  if (typeof value !== 'string') return null;
  const match = PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return value as LocalDate;
}

/** Throws on an invalid date; for constants, tests and values already validated upstream. */
export function unsafeLocalDate(value: string): LocalDate {
  const parsed = parseLocalDate(value);
  if (parsed === null) throw new RangeError(`Invalid local date: ${value}`);
  return parsed;
}

export function localDate(year: number, month: number, day: number): LocalDate {
  return unsafeLocalDate(format(year, month, day));
}

interface DateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

function partsOf(day: LocalDate): DateParts {
  return {
    year: Number(day.slice(0, 4)),
    month: Number(day.slice(5, 7)),
    day: Number(day.slice(8, 10)),
  };
}

function utcMs(day: LocalDate): number {
  const p = partsOf(day);
  return Date.UTC(p.year, p.month - 1, p.day);
}

function fromUtcMs(ms: number): LocalDate {
  const d = new Date(ms);
  return format(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function yearOf(day: LocalDate): number {
  return partsOf(day).year;
}

export function monthOf(day: LocalDate): number {
  return partsOf(day).month;
}

export function dayOfMonth(day: LocalDate): number {
  return partsOf(day).day;
}

export function addDays(day: LocalDate, days: number): LocalDate {
  return fromUtcMs(utcMs(day) + days * DAY_MS);
}

/** Adds calendar months, clamping the day to the target month's length (31 Mar - 1 = 28/29 Feb). */
export function addMonths(day: LocalDate, months: number): LocalDate {
  const p = partsOf(day);
  const index = p.year * 12 + (p.month - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return format(year, month, Math.min(p.day, daysInMonth(year, month)));
}

/** `to - from` in whole days (negative when `to` is earlier). */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round((utcMs(to) - utcMs(from)) / DAY_MS);
}

export function compareLocalDates(a: LocalDate, b: LocalDate): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function minLocalDate(a: LocalDate, b: LocalDate): LocalDate {
  return a <= b ? a : b;
}

export function maxLocalDate(a: LocalDate, b: LocalDate): LocalDate {
  return a >= b ? a : b;
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekdayOf(day: LocalDate): number {
  return new Date(utcMs(day)).getUTCDay();
}

export function startOfMonth(day: LocalDate): LocalDate {
  const p = partsOf(day);
  return format(p.year, p.month, 1);
}

export function endOfMonth(day: LocalDate): LocalDate {
  const p = partsOf(day);
  return format(p.year, p.month, daysInMonth(p.year, p.month));
}

/** Quarters start in January, April, July and October; Indian fiscal quarters coincide. */
export function startOfQuarter(day: LocalDate): LocalDate {
  const p = partsOf(day);
  return format(p.year, p.month - ((p.month - 1) % 3), 1);
}

/** Monday of the ISO week containing `day`. */
export function startOfWeek(day: LocalDate): LocalDate {
  return addDays(day, -((weekdayOf(day) + 6) % 7));
}

/** First day of the fiscal year containing `day` (India: 1 April, `startMonth` 4). */
export function fiscalYearStart(day: LocalDate, startMonth = 4): LocalDate {
  const p = partsOf(day);
  const year = p.month >= startMonth ? p.year : p.year - 1;
  return format(year, startMonth, 1);
}

/** Every day from `from` to `to`, both included. */
export function eachDay(from: LocalDate, to: LocalDate): LocalDate[] {
  const out: LocalDate[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) out.push(day);
  return out;
}

// -----------------------------------------------------------------------------------------------
// Time zones (Intl is available in Node, Deno and Hermes)
// -----------------------------------------------------------------------------------------------

interface ZonedParts extends DateParts {
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

/** Wall-clock fields of `instant` in `timeZone`. */
export function zonedParts(instant: Date, timeZone: string): ZonedParts {
  const values: Record<string, number> = {};
  for (const part of formatterFor(timeZone).formatToParts(instant)) {
    if (part.type !== 'literal') values[part.type] = Number(part.value);
  }
  return {
    year: values.year ?? 0,
    month: values.month ?? 0,
    day: values.day ?? 0,
    hour: (values.hour ?? 0) % 24,
    minute: values.minute ?? 0,
    second: values.second ?? 0,
  };
}

/** The local calendar day of an instant: the bucket key of every daily read model. */
export function toLocalDate(instant: Date, timeZone: string): LocalDate {
  const p = zonedParts(instant, timeZone);
  return format(p.year, p.month, p.day);
}

function offsetMs(instant: Date, timeZone: string): number {
  const p = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The instant at which the wall clock of `timeZone` shows `day` at `hour:minute`. */
export function zonedInstant(day: LocalDate, hour: number, minute: number, timeZone: string): Date {
  const guess = utcMs(day) + (hour * 60 + minute) * 60_000;
  const first = guess - offsetMs(new Date(guess), timeZone);
  const second = guess - offsetMs(new Date(first), timeZone);
  return new Date(second);
}
