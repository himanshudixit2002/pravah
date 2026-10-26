import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { ReportingErrors } from './errors';
import {
  addDays,
  addMonths,
  daysBetween,
  fiscalYearStart,
  minLocalDate,
  startOfMonth,
  startOfQuarter,
  type LocalDate,
} from './local-date';

/** Dashboard periods. Each is compared with the equivalent span just before it. */
export const PERIODS = ['today', '7d', '30d', 'mtd', 'qtd', 'ytd'] as const;
export type Period = (typeof PERIODS)[number];

export function isPeriod(value: unknown): value is Period {
  return typeof value === 'string' && (PERIODS as readonly string[]).includes(value);
}

/** An inclusive range of local days. */
export interface DayRange {
  readonly from: LocalDate;
  readonly to: LocalDate;
}

/** Ten years: long enough for any report, short enough to keep a scan bounded. */
export const MAX_RANGE_DAYS = 3_660;

export function dayRange(from: LocalDate, to: LocalDate): Result<DayRange, DomainError> {
  const span = daysBetween(from, to);
  if (span < 0) return err(ReportingErrors.RangeInvalid({ from, to, reason: 'end before start' }));
  if (span + 1 > MAX_RANGE_DAYS)
    return err(ReportingErrors.RangeInvalid({ from, to, reason: 'longer than ten years' }));
  return ok({ from, to });
}

export function rangeLength(range: DayRange): number {
  return daysBetween(range.from, range.to) + 1;
}

export function rangeContains(range: DayRange, day: LocalDate): boolean {
  return day >= range.from && day <= range.to;
}

/** The span of the same length that ends the day before `range` starts. */
export function precedingRange(range: DayRange): DayRange {
  const length = rangeLength(range);
  return { from: addDays(range.from, -length), to: addDays(range.from, -1) };
}

export interface PeriodRanges {
  readonly period: Period;
  readonly current: DayRange;
  readonly previous: DayRange;
}

/**
 * "To date" periods compare with the same elapsed span of the previous month, quarter or fiscal
 * year, capped at that period's end: 31 March MTD compares with 1-28 (or 29) February.
 */
function toDate(
  start: LocalDate,
  previousStart: LocalDate,
  today: LocalDate,
): PeriodRanges['previous'] {
  const elapsed = daysBetween(start, today);
  return {
    from: previousStart,
    to: minLocalDate(addDays(previousStart, elapsed), addDays(start, -1)),
  };
}

/** Resolves a dashboard period against `today` (a local date in the reporting timezone). */
export function resolvePeriod(
  period: Period,
  today: LocalDate,
  fiscalYearStartMonth = 4,
): PeriodRanges {
  switch (period) {
    case 'today':
    case '7d':
    case '30d': {
      const days = period === 'today' ? 1 : period === '7d' ? 7 : 30;
      const current = { from: addDays(today, -(days - 1)), to: today };
      return { period, current, previous: precedingRange(current) };
    }
    case 'mtd': {
      const start = startOfMonth(today);
      return {
        period,
        current: { from: start, to: today },
        previous: toDate(start, addMonths(start, -1), today),
      };
    }
    case 'qtd': {
      const start = startOfQuarter(today);
      return {
        period,
        current: { from: start, to: today },
        previous: toDate(start, addMonths(start, -3), today),
      };
    }
    case 'ytd': {
      const start = fiscalYearStart(today, fiscalYearStartMonth);
      return {
        period,
        current: { from: start, to: today },
        previous: toDate(start, addMonths(start, -12), today),
      };
    }
  }
}
