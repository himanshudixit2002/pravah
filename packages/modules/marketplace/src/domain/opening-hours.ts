import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { MarketplaceErrors } from './errors';
import { isValidTimezone, localDateTime, previousDate, previousWeekday } from './local-time';
import { MARKETPLACE_LIMITS, WEEKDAYS, type Weekday } from './types';
import { ISO_DATE_PATTERN } from './validation';

/** `HH:MM` on a 24-hour clock in the business's time zone. */
export const OPEN_TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
/** Closing times may also be `24:00` (open until midnight). */
export const CLOSE_TIME_PATTERN = /^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$/;

/**
 * One opening range. `close < open` means the range runs past midnight into the next day
 * (`18:00`-`02:00`); `close = 24:00` ends exactly at midnight.
 */
export interface TimeRange {
  readonly open: string;
  readonly close: string;
}

export type WeeklyHours = Readonly<Partial<Record<Weekday, readonly TimeRange[]>>>;

export interface Holiday {
  /** `YYYY-MM-DD` in the business's time zone. */
  readonly date: string;
  readonly label: string | null;
}

export const EMPTY_HOURS: WeeklyHours = {};

export function isOvernight(range: TimeRange): boolean {
  return range.close !== '24:00' && range.close < range.open;
}

/** Minutes covered on the opening day: overnight ranges run to 24:00 there. */
function sameDayEnd(range: TimeRange): string {
  return isOvernight(range) ? '24:00' : range.close;
}

function invalidHours(reason: string): DomainError {
  return MarketplaceErrors.InvalidHours({ reason });
}

/**
 * Valid days, `HH:MM` times, `open ≠ close`, at most four ranges a day, no overlap on the opening
 * day, and at most one overnight range (the last one of the day). Ranges come back sorted.
 */
export function validateWeeklyHours(hours: WeeklyHours): Result<WeeklyHours, DomainError> {
  const out: Partial<Record<Weekday, readonly TimeRange[]>> = {};
  for (const [day, ranges = []] of Object.entries<readonly TimeRange[] | undefined>(hours)) {
    if (!WEEKDAYS.includes(day as Weekday)) return err(invalidHours(`unknown day ${day}`));
    if (ranges.length > MARKETPLACE_LIMITS.rangesPerDayMax) {
      return err(invalidHours(`at most ${MARKETPLACE_LIMITS.rangesPerDayMax} ranges on ${day}`));
    }
    for (const range of ranges) {
      if (!OPEN_TIME_PATTERN.test(range.open) || !CLOSE_TIME_PATTERN.test(range.close)) {
        return err(invalidHours(`times on ${day} must be HH:MM`));
      }
      if (range.open === range.close) return err(invalidHours(`empty range on ${day}`));
    }
    const sorted = [...ranges].sort((a, b) => a.open.localeCompare(b.open));
    for (let i = 1; i < sorted.length; i += 1) {
      const previous = sorted[i - 1];
      const current = sorted[i];
      if (previous && current && current.open < sameDayEnd(previous)) {
        return err(invalidHours(`ranges overlap on ${day}`));
      }
    }
    const overnight = sorted.filter(isOvernight);
    if (overnight.length > 1 || (overnight.length === 1 && sorted.at(-1) !== overnight[0])) {
      return err(invalidHours(`only the last range of ${day} may run past midnight`));
    }
    if (sorted.length > 0)
      out[day as Weekday] = sorted.map((r) => ({ open: r.open, close: r.close }));
  }
  return ok(out);
}

/** ISO dates, unique, at most 60; labels trimmed to `null` when blank. Sorted by date. */
export function validateHolidays(holidays: readonly Holiday[]): Result<Holiday[], DomainError> {
  if (holidays.length > MARKETPLACE_LIMITS.holidaysMax) {
    return err(invalidHours(`at most ${MARKETPLACE_LIMITS.holidaysMax} holidays`));
  }
  const seen = new Set<string>();
  const out: Holiday[] = [];
  for (const holiday of holidays) {
    if (!ISO_DATE_PATTERN.test(holiday.date))
      return err(invalidHours('holidays must be ISO dates'));
    if (seen.has(holiday.date)) return err(invalidHours(`duplicate holiday ${holiday.date}`));
    const label = holiday.label?.trim() ?? '';
    if (label.length > MARKETPLACE_LIMITS.holidayLabelMax) {
      return err(
        invalidHours(`holiday labels are at most ${MARKETPLACE_LIMITS.holidayLabelMax} characters`),
      );
    }
    seen.add(holiday.date);
    out.push({ date: holiday.date, label: label.length === 0 ? null : label });
  }
  return ok(out.sort((a, b) => a.date.localeCompare(b.date)));
}

export function validateTimezone(timeZone: string): Result<string, DomainError> {
  return isValidTimezone(timeZone)
    ? ok(timeZone)
    : err(MarketplaceErrors.InvalidTimezone({ timeZone }));
}

export interface OpeningStatus {
  readonly isOpen: boolean;
  readonly weekday: Weekday;
  /** The local date at `at` is a holiday (ranges starting today are cancelled). */
  readonly isHoliday: boolean;
  /** Ranges that start today (empty on a holiday). */
  readonly todayRanges: readonly TimeRange[];
}

/**
 * Open-now in the business's time zone. Rules (mirrored by `app.marketplace_is_open` in SQL):
 * a range counts on the day it starts; an overnight range also covers the next morning until
 * `close`; a holiday cancels the ranges that start on that date, including their overnight tail,
 * but a range that started the evening before still runs into the holiday morning.
 */
export function openingStatus(
  hours: WeeklyHours,
  holidayDates: readonly string[],
  timeZone: string,
  at: Date,
): OpeningStatus {
  const local = localDateTime(at, timeZone);
  const holidays = new Set(holidayDates);
  const isHoliday = holidays.has(local.date);
  const todayRanges = isHoliday ? [] : (hours[local.weekday] ?? []);
  const openToday = todayRanges.some((r) => local.time >= r.open && local.time < sameDayEnd(r));
  const yesterdayOff = holidays.has(previousDate(local.date));
  const spill = yesterdayOff
    ? false
    : (hours[previousWeekday(local.weekday)] ?? []).some(
        (r) => isOvernight(r) && local.time < r.close,
      );
  return { isOpen: openToday || spill, weekday: local.weekday, isHoliday, todayRanges };
}

export function isOpenAt(
  hours: WeeklyHours,
  holidayDates: readonly string[],
  timeZone: string,
  at: Date,
): boolean {
  return openingStatus(hours, holidayDates, timeZone, at).isOpen;
}

export function hasAnyHours(hours: WeeklyHours): boolean {
  return Object.values(hours).some((ranges) => (ranges?.length ?? 0) > 0);
}
