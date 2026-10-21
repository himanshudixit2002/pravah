import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND, toEpochMs } from './countdown';

/** Injected copy so the app's i18n catalog owns every string. */
export interface RelativeTimeStrings {
  readonly justNow: string;
  readonly seconds: (n: number) => string;
  readonly minutes: (n: number) => string;
  readonly hours: (n: number) => string;
  readonly days: (n: number) => string;
  readonly weeks: (n: number) => string;
  readonly months: (n: number) => string;
  readonly years: (n: number) => string;
  /** Wraps a unit label for the past, e.g. "{label} ago". */
  readonly past: (label: string) => string;
  /** Wraps a unit label for the future, e.g. "in {label}". */
  readonly future: (label: string) => string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const englishRelativeTimeStrings: RelativeTimeStrings = {
  justNow: 'just now',
  seconds: (n) => plural(n, 'second', 'seconds'),
  minutes: (n) => plural(n, 'minute', 'minutes'),
  hours: (n) => plural(n, 'hour', 'hours'),
  days: (n) => plural(n, 'day', 'days'),
  weeks: (n) => plural(n, 'week', 'weeks'),
  months: (n) => plural(n, 'month', 'months'),
  years: (n) => plural(n, 'year', 'years'),
  past: (label) => `${label} ago`,
  future: (label) => `in ${label}`,
};

export interface FormatRelativeTimeOptions {
  readonly strings?: RelativeTimeStrings;
  /** Below this many seconds the output is `justNow`. Default 45. */
  readonly justNowThresholdSeconds?: number;
}

/** "3 minutes ago", "in 2 days", "just now". Deterministic: `now` is always injected. */
export function formatRelativeTime(
  target: Date | number | string,
  now: Date | number | string,
  options: FormatRelativeTimeOptions = {},
): string {
  const strings = options.strings ?? englishRelativeTimeStrings;
  const threshold = options.justNowThresholdSeconds ?? 45;
  const diff = toEpochMs(target) - toEpochMs(now);
  const abs = Math.abs(diff);
  const wrap = diff < 0 ? strings.past : strings.future;
  if (abs < threshold * MS_PER_SECOND) return strings.justNow;
  if (abs < MS_PER_MINUTE) return wrap(strings.seconds(Math.round(abs / MS_PER_SECOND)));
  if (abs < MS_PER_HOUR) return wrap(strings.minutes(Math.round(abs / MS_PER_MINUTE)));
  if (abs < MS_PER_DAY) return wrap(strings.hours(Math.round(abs / MS_PER_HOUR)));
  const days = Math.round(abs / MS_PER_DAY);
  if (days < 7) return wrap(strings.days(days));
  if (days < 30) return wrap(strings.weeks(Math.round(days / 7)));
  if (days < 365) return wrap(strings.months(Math.round(days / 30)));
  return wrap(strings.years(Math.round(days / 365)));
}
