export const MS_PER_SECOND = 1000;
export const MS_PER_MINUTE = 60 * MS_PER_SECOND;
export const MS_PER_HOUR = 60 * MS_PER_MINUTE;
export const MS_PER_DAY = 24 * MS_PER_HOUR;

export interface CountdownParts {
  /** Milliseconds left, never negative. */
  readonly totalMs: number;
  readonly days: number;
  readonly hours: number;
  readonly minutes: number;
  readonly seconds: number;
  readonly expired: boolean;
}

/** Accepts a `Date`, epoch milliseconds or an ISO string. Invalid input counts as already expired. */
export function toEpochMs(input: Date | number | string): number {
  if (input instanceof Date) return input.getTime();
  if (typeof input === 'number') return input;
  const parsed = Date.parse(input);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** Splits the time between `nowMs` and `targetMs` into display units. Seconds are rounded up so "0s" means expired. */
export function countdownParts(targetMs: number, nowMs: number): CountdownParts {
  const remaining = Math.max(0, targetMs - nowMs);
  const wholeSeconds = Math.ceil(remaining / MS_PER_SECOND);
  const days = Math.floor(wholeSeconds / 86_400);
  const hours = Math.floor((wholeSeconds % 86_400) / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const seconds = wholeSeconds % 60;
  return { totalMs: remaining, days, hours, minutes, seconds, expired: remaining === 0 };
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export interface FormatCountdownOptions {
  /** Show a leading day count when at least one day remains. Default true. */
  readonly showDays?: boolean;
  /** Suffix appended to the day count, e.g. "d". Default "d". */
  readonly daySuffix?: string;
  /** Always show the hours segment even when zero. Default true. */
  readonly alwaysShowHours?: boolean;
}

/** "1d 02:03:04", "02:03:04" or "03:04" depending on options and remaining time. */
export function formatCountdown(
  parts: CountdownParts,
  options: FormatCountdownOptions = {},
): string {
  const { showDays = true, daySuffix = 'd', alwaysShowHours = true } = options;
  const hoursValue = showDays ? parts.hours : parts.days * 24 + parts.hours;
  const segments: string[] = [];
  if (hoursValue > 0 || alwaysShowHours) segments.push(pad2(hoursValue));
  segments.push(pad2(parts.minutes), pad2(parts.seconds));
  const clock = segments.join(':');
  return showDays && parts.days > 0 ? `${parts.days}${daySuffix} ${clock}` : clock;
}

/** Milliseconds until the next whole-second boundary, so a ticking timer stays aligned. */
export function msUntilNextSecond(nowMs: number): number {
  const rem = nowMs % MS_PER_SECOND;
  return rem === 0 ? MS_PER_SECOND : MS_PER_SECOND - rem;
}
