import { DEFAULT_TIMEZONE } from '@pravah/kernel';

/**
 * Wall-clock helpers. Campaign schedules, active hours, per-day limits and birthday windows are all in
 * the campaign's timezone (default Asia/Kolkata), never the server's. Pure functions over `Intl`, which
 * Node, Deno and Hermes all ship.
 */
export interface LocalParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  /** ISO weekday: 1 = Monday ... 7 = Sunday. */
  readonly weekday: number;
}

const WEEKDAYS: Readonly<Record<string, number>> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timezone: string): Intl.DateTimeFormat {
  let f = formatters.get(timezone);
  if (!f) {
    // `en-US` with numeric fields prints identically on every engine.
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timezone, f);
  }
  return f;
}

export function isValidTimezone(timezone: string): boolean {
  if (timezone.trim() === '' || timezone !== timezone.trim()) return false;
  try {
    formatterFor(timezone);
    return true;
  } catch {
    return false;
  }
}

/** Breaks an instant into wall-clock parts in `timezone` (validate the zone first). */
export function localParts(instant: Date, timezone: string = DEFAULT_TIMEZONE): LocalParts {
  const parts: Record<string, string> = {};
  for (const part of formatterFor(timezone).formatToParts(instant)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  return {
    year: Number(parts.year ?? 1970),
    month: Number(parts.month ?? 1),
    day: Number(parts.day ?? 1),
    // Some engines print midnight as 24 even with h23.
    hour: Number(parts.hour ?? 0) % 24,
    minute: Number(parts.minute ?? 0),
    second: Number(parts.second ?? 0),
    weekday: WEEKDAYS[parts.weekday ?? 'Mon'] ?? 1,
  };
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

/** `YYYY-MM-DD` of the instant in `timezone`: the key of per-day counters. */
export function localDate(instant: Date, timezone: string = DEFAULT_TIMEZONE): string {
  const p = localParts(instant, timezone);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

/** Minutes since local midnight. */
export function localMinuteOfDay(instant: Date, timezone: string = DEFAULT_TIMEZONE): number {
  const p = localParts(instant, timezone);
  return p.hour * 60 + p.minute;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `HH:MM` (00:00..23:59) to minutes since midnight, or null. */
export function parseTimeOfDay(value: string): number | null {
  const m = TIME_PATTERN.exec(value);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** A real calendar date `YYYY-MM-DD` (rejects 2026-02-30), as [year, month, day]. */
export function parseIsoDate(value: string): readonly [number, number, number] | null {
  const m = DATE_PATTERN.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
    ? [year, month, day]
    : null;
}

/** Whole days from date `a` to date `b` (both `YYYY-MM-DD`); positive when `b` is later. */
export function daysBetween(a: string, b: string): number {
  const pa = parseIsoDate(a);
  const pb = parseIsoDate(b);
  if (!pa || !pb) return Number.NaN;
  return Math.round(
    (Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86_400_000,
  );
}

/** Adds days to a `YYYY-MM-DD` date. */
export function addDays(date: string, days: number): string {
  const p = parseIsoDate(date);
  if (!p) return date;
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + days));
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function offsetMs(instant: Date, timezone: string): number {
  const truncated = new Date(Math.floor(instant.getTime() / 1000) * 1000);
  const p = localParts(truncated, timezone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - truncated.getTime();
}

/**
 * The instant at which the wall clock in `timezone` shows `date` and `time` (default midnight). Two
 * passes handle a DST offset change between guess and answer; IST never shifts.
 */
export function zonedInstant(date: string, timezone: string, time = '00:00'): Date | null {
  const d = parseIsoDate(date);
  const minutes = parseTimeOfDay(time);
  if (!d || minutes === null) return null;
  const naive = Date.UTC(d[0], d[1] - 1, d[2], Math.floor(minutes / 60), minutes % 60, 0);
  const guess = new Date(naive - offsetMs(new Date(naive), timezone));
  return new Date(naive - offsetMs(guess, timezone));
}
