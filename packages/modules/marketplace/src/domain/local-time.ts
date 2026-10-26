import { WEEKDAYS, type Weekday } from './types';

/** A wall-clock reading in one time zone. */
export interface LocalDateTime {
  /** `YYYY-MM-DD` */
  readonly date: string;
  /** `HH:MM`, 24-hour clock */
  readonly time: string;
  readonly weekday: Weekday;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timeZone);
  if (cached) return cached;
  const created = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });
  formatters.set(timeZone, created);
  return created;
}

/** True when the runtime knows the IANA zone (Intl throws a RangeError otherwise). */
export function isValidTimezone(timeZone: string): boolean {
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

/**
 * The wall clock in `timeZone` at `at`. Intl is part of every runtime the domain runs on (Node, Deno,
 * Hermes), so this stays framework-free. Callers validate the zone first (`isValidTimezone`).
 */
export function localDateTime(at: Date, timeZone: string): LocalDateTime {
  const parts = new Map(
    formatterFor(timeZone)
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const weekdayIndex = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(
    parts.get('weekday') ?? '',
  );
  return {
    date: `${parts.get('year') ?? ''}-${parts.get('month') ?? ''}-${parts.get('day') ?? ''}`,
    time: `${parts.get('hour') ?? ''}:${parts.get('minute') ?? ''}`,
    weekday: WEEKDAYS[weekdayIndex] ?? 'mon',
  };
}

/** The calendar day before an ISO date (`2026-03-01` → `2026-02-28`). */
export function previousDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const previous = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) - 1));
  return previous.toISOString().slice(0, 10);
}

export function previousWeekday(day: Weekday): Weekday {
  const index = WEEKDAYS.indexOf(day);
  return WEEKDAYS[(index + WEEKDAYS.length - 1) % WEEKDAYS.length] ?? 'sun';
}
