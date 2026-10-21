import { DEFAULT_TIMEZONE } from '@pravah/kernel';
import { type Locale } from './locale';

/** Wall-clock parts of an instant in a zone. */
export interface LocalDateTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timezone: string): Intl.DateTimeFormat {
  let f = formatters.get(timezone);
  if (!f) {
    // `en-US` with numeric fields is the one shape every engine (Node, Deno, Hermes) prints identically.
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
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

/** Breaks an instant into wall-clock parts in `timezone` (throws for an unknown zone: validate first). */
export function localDateTime(instant: Date, timezone: string = DEFAULT_TIMEZONE): LocalDateTime {
  const parts: Record<string, number> = {};
  for (const part of formatterFor(timezone).formatToParts(instant)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return {
    year: parts.year ?? 1970,
    month: parts.month ?? 1,
    day: parts.day ?? 1,
    // Some engines print midnight as 24 even with h23; normalise.
    hour: (parts.hour ?? 0) % 24,
    minute: parts.minute ?? 0,
    second: parts.second ?? 0,
  };
}

function asUtcMs(local: LocalDateTime): number {
  return Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
}

/** Offset of `timezone` from UTC at `instant`, in milliseconds (IST is +19 800 000). */
export function timezoneOffsetMs(instant: Date, timezone: string = DEFAULT_TIMEZONE): number {
  const truncated = new Date(Math.floor(instant.getTime() / 1000) * 1000);
  return asUtcMs(localDateTime(truncated, timezone)) - truncated.getTime();
}

/**
 * Converts wall-clock parts in `timezone` to an instant. Two passes handle the offset changing between
 * the guess and the answer (DST zones); IST never shifts, so the second pass is a no-op there.
 */
export function zonedTimeToUtc(local: LocalDateTime, timezone: string = DEFAULT_TIMEZONE): Date {
  const naive = asUtcMs(local);
  const guess = new Date(naive - timezoneOffsetMs(new Date(naive), timezone));
  return new Date(naive - timezoneOffsetMs(guess, timezone));
}

/** Adds whole days to wall-clock parts (month and year roll over). */
export function addLocalDays(local: LocalDateTime, days: number): LocalDateTime {
  const d = new Date(Date.UTC(local.year, local.month - 1, local.day + days));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: local.hour,
    minute: local.minute,
    second: local.second,
  };
}

const MONTHS: Readonly<Record<Locale, readonly string[]>> = {
  'en-IN': ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  'hi-IN': [
    'जनवरी',
    'फ़रवरी',
    'मार्च',
    'अप्रैल',
    'मई',
    'जून',
    'जुलाई',
    'अगस्त',
    'सितंबर',
    'अक्टूबर',
    'नवंबर',
    'दिसंबर',
  ],
};

/** "12 Apr 2026" / "12 अप्रैल 2026": deterministic in every engine because it never uses Intl formatting. */
export function formatDate(
  instant: Date,
  locale: Locale,
  timezone: string = DEFAULT_TIMEZONE,
): string {
  const l = localDateTime(instant, timezone);
  const month = MONTHS[locale][l.month - 1] ?? '';
  return `${l.day} ${month} ${l.year}`;
}

/** "7:30 pm" / "शाम 7:30". */
export function formatTime(
  instant: Date,
  locale: Locale,
  timezone: string = DEFAULT_TIMEZONE,
): string {
  const l = localDateTime(instant, timezone);
  const hour12 = l.hour % 12 === 0 ? 12 : l.hour % 12;
  const minutes = l.minute.toString().padStart(2, '0');
  if (locale === 'hi-IN') {
    const period = l.hour < 12 ? 'सुबह' : l.hour < 17 ? 'दोपहर' : l.hour < 20 ? 'शाम' : 'रात';
    return `${period} ${hour12}:${minutes}`;
  }
  return `${hour12}:${minutes} ${l.hour < 12 ? 'am' : 'pm'}`;
}

/** "12 Apr 2026, 7:30 pm". */
export function formatDateTime(
  instant: Date,
  locale: Locale,
  timezone: string = DEFAULT_TIMEZONE,
): string {
  return `${formatDate(instant, locale, timezone)}, ${formatTime(instant, locale, timezone)}`;
}
