import { DEFAULT_TIMEZONE, type Brand } from '@pravah/kernel';

/** A calendar date `YYYY-MM-DD` (schedules, fiscal years). Instants stay `Date`s. */
export type IsoDate = Brand<string, 'IsoDate'>;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

function parts(date: IsoDate): [number, number, number] {
  const match = ISO_DATE.exec(date);
  return [Number(match?.[1]), Number(match?.[2]), Number(match?.[3])];
}

function fromParts(year: number, month: number, day: number): IsoDate {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` as IsoDate;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** True for a real calendar date (`2026-02-30` is not). */
export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

/** Brands a trusted string (validated input, a database `date`). */
export function isoDate(value: string): IsoDate {
  return value as IsoDate;
}

export function compareIsoDates(a: IsoDate, b: IsoDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const [year, month, day] = parts(date);
  const shifted = new Date(Date.UTC(year, month - 1, day) + days * DAY_MS);
  return fromParts(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

/**
 * Adds whole months, clamping to the month's last day: 31 Jan + 1 month is 28 (or 29) Feb, the
 * same rule as Postgres `date + interval 'n months'`. Callers add to the anchor date, never to a
 * previous result, so a 31st schedule comes back to the 31st after a short month.
 */
export function addMonths(date: IsoDate, months: number): IsoDate {
  const [year, month, day] = parts(date);
  const index = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(index / 12);
  const targetMonth = index - targetYear * 12 + 1;
  return fromParts(targetYear, targetMonth, Math.min(day, daysInMonth(targetYear, targetMonth)));
}

/** Calendar date of an instant in a time zone (UTC when the engine has no zone data). */
export function localDateOf(instant: Date, timeZone: string = DEFAULT_TIMEZONE): IsoDate {
  try {
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(instant);
    const get = (type: string): number => Number(formatted.find((p) => p.type === type)?.value);
    return fromParts(get('year'), get('month'), get('day'));
  } catch {
    return fromParts(instant.getUTCFullYear(), instant.getUTCMonth() + 1, instant.getUTCDate());
  }
}

function zoneOffsetMs(instant: Date, timeZone: string): number {
  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (type: string): number => Number(formatted.find((p) => p.type === type)?.value);
  const wall = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return wall - Math.floor(instant.getTime() / 60_000) * 60_000;
}

/** The instant a calendar day starts in a time zone: SQL `date::timestamp at time zone tz`. */
export function startOfLocalDay(date: IsoDate, timeZone: string = DEFAULT_TIMEZONE): Date {
  const [year, month, day] = parts(date);
  const guess = Date.UTC(year, month - 1, day);
  try {
    const offset = zoneOffsetMs(new Date(guess), timeZone);
    const candidate = guess - offset;
    // Daylight-saving zones: the offset at midnight may differ from the offset at the guess.
    const corrected = zoneOffsetMs(new Date(candidate), timeZone);
    return new Date(guess - corrected);
  } catch {
    return new Date(guess);
  }
}

/** Indian fiscal year label of a calendar date: `2026-04-01` is `2026-27` (foundation rule). */
export function fiscalYearOf(date: IsoDate, startMonth = 4): string {
  const [year, month] = parts(date);
  const start = month >= startMonth ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Whole days from `from` to `to` (negative when `to` is earlier), counted in 24-hour steps. */
export function wholeDaysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / DAY_MS);
}

export function addDaysToInstant(instant: Date, days: number): Date {
  return new Date(instant.getTime() + days * DAY_MS);
}
