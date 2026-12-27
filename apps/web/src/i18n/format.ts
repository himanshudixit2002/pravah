import { DEFAULT_TIMEZONE, groupDigits } from '@pravah/kernel';
import { DEFAULT_LOCALE } from './config';
import { intlFormats } from './formats';

/**
 * Locale- and time-zone-aware formatting for places that are not React components (PDFs, emails,
 * metadata, server logs shown to users). Components use next-intl's `useFormatter`/`getFormatter`
 * with the same named formats. Money always goes through the kernel `Money.format()`.
 */

export type DateInput = Date | string | number;

export interface DateFormatOptions {
  readonly locale?: string | undefined;
  /** IANA zone: the organization's or user's; defaults to Asia/Kolkata. */
  readonly timeZone?: string | undefined;
}

function toDate(value: DateInput): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError(`Invalid date: ${String(value)}`);
  return date;
}

function dateTimeFormat(
  options: DateFormatOptions,
  pattern: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(options.locale ?? DEFAULT_LOCALE, {
    ...pattern,
    timeZone: options.timeZone ?? DEFAULT_TIMEZONE,
  });
}

/** "26 Oct 2026" (en-IN), "26 अक्टू॰ 2026" (hi-IN). */
export function formatDate(value: DateInput, options: DateFormatOptions = {}): string {
  return dateTimeFormat(options, intlFormats.dateTime.short).format(toDate(value));
}

/** "Monday, 26 October 2026". */
export function formatLongDate(value: DateInput, options: DateFormatOptions = {}): string {
  return dateTimeFormat(options, intlFormats.dateTime.long).format(toDate(value));
}

/** "26 Oct 2026, 5:30 pm" in the given zone. */
export function formatDateTime(value: DateInput, options: DateFormatOptions = {}): string {
  return dateTimeFormat(options, intlFormats.dateTime.dateTime).format(toDate(value));
}

export function formatTime(value: DateInput, options: DateFormatOptions = {}): string {
  return dateTimeFormat(options, intlFormats.dateTime.time).format(toDate(value));
}

interface RelativeStep {
  readonly unit: Intl.RelativeTimeFormatUnit;
  readonly seconds: number;
  /** Use this unit while the distance is below this many seconds. */
  readonly until: number;
}

const YEARS: RelativeStep = {
  unit: 'year',
  seconds: 365 * 86_400,
  until: Number.POSITIVE_INFINITY,
};

const RELATIVE_STEPS: readonly RelativeStep[] = [
  { unit: 'second', seconds: 1, until: 45 },
  { unit: 'minute', seconds: 60, until: 45 * 60 },
  { unit: 'hour', seconds: 3600, until: 22 * 3600 },
  { unit: 'day', seconds: 86_400, until: 26 * 86_400 },
  { unit: 'month', seconds: 30 * 86_400, until: 320 * 86_400 },
  YEARS,
];

export interface RelativeFormatOptions {
  readonly locale?: string | undefined;
  /** Pass the request clock's `now()` so server and client agree and tests stay deterministic. */
  readonly now: DateInput;
}

/** "5 minutes ago", "yesterday", "in 3 days" (Intl handles the wording per locale). */
export function formatRelative(value: DateInput, options: RelativeFormatOptions): string {
  const diffSeconds = (toDate(value).getTime() - toDate(options.now).getTime()) / 1000;
  const absolute = Math.abs(diffSeconds);
  const step = RELATIVE_STEPS.find((candidate) => absolute < candidate.until) ?? YEARS;
  const formatter = new Intl.RelativeTimeFormat(options.locale ?? DEFAULT_LOCALE, {
    numeric: 'auto',
  });
  return formatter.format(Math.round(diffSeconds / step.seconds), step.unit);
}

const INDIAN_LOCALE = /^(en|hi|bn|ta|te|mr|gu|kn|ml|pa|or)-IN$/i;

/**
 * Whole numbers with lakh/crore grouping for Indian locales (1,00,000), computed by the kernel so
 * every JavaScript engine agrees. Use `Money.format()` for amounts.
 */
export function formatNumber(value: number | bigint, options: { locale?: string } = {}): string {
  const locale = options.locale ?? DEFAULT_LOCALE;
  const asBigInt = typeof value === 'bigint' ? value : BigInt(Math.trunc(value));
  const negative = asBigInt < 0n;
  const digits = (negative ? -asBigInt : asBigInt).toString();
  const grouped = groupDigits(digits, INDIAN_LOCALE.test(locale) ? 'indian' : 'western');
  return `${negative ? '-' : ''}${grouped}`;
}

/** The calendar year of an instant in a time zone (31 Dec 23:00 UTC is already next year in IST). */
export function yearIn(value: DateInput, timeZone: string = DEFAULT_TIMEZONE): number {
  return Number(
    new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone }).format(toDate(value)),
  );
}
