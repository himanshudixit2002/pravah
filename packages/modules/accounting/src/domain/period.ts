import {
  CommonErrors,
  err,
  ok,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import {
  addDays,
  addMonths,
  compareIsoDates,
  endOfMonth,
  isWithin,
  isoDateFromParts,
  partsOf,
  type IsoDate,
} from './dates';
import { type FiscalYearId, type JournalId, type PeriodId } from './ids';

export const FISCAL_YEAR_STATUSES = ['open', 'closed'] as const;
export type FiscalYearStatus = (typeof FISCAL_YEAR_STATUSES)[number];

export const PERIOD_STATUSES = ['open', 'locked'] as const;
export type PeriodStatus = (typeof PERIOD_STATUSES)[number];

export interface FiscalYear {
  readonly id: FiscalYearId;
  readonly organizationId: OrganizationId;
  /** `2026-27` for April 2026 to March 2027 (matches `app.fiscal_year`). */
  readonly label: string;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly status: FiscalYearStatus;
  readonly closedAt: Date | null;
  readonly closingJournalId: JournalId | null;
  readonly version: number;
}

export interface AccountingPeriod {
  readonly id: PeriodId;
  readonly organizationId: OrganizationId;
  readonly fiscalYearId: FiscalYearId;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly status: PeriodStatus;
  readonly lockedBy: UserId | null;
  readonly lockedAt: Date | null;
  readonly version: number;
}

export interface FiscalYearBounds {
  readonly label: string;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
}

/** The fiscal year containing `date` for a calendar that starts in `startMonth` (1-12). */
export function fiscalYearBounds(date: IsoDate, startMonth: number): FiscalYearBounds {
  const { year, month } = partsOf(date);
  const startYear = month >= startMonth ? year : year - 1;
  const startDate = isoDateFromParts(startYear, startMonth, 1);
  const endDate = addDays(addMonths(startDate, 12), -1);
  const label =
    startMonth === 1
      ? `${startYear}`
      : `${startYear}-${((startYear + 1) % 100).toString().padStart(2, '0')}`;
  return { label, startDate, endDate };
}

export function nextFiscalYearBounds(
  current: FiscalYearBounds,
  startMonth: number,
): FiscalYearBounds {
  return fiscalYearBounds(addDays(current.endDate, 1), startMonth);
}

/** Calendar-month periods covering the fiscal year; the first and last align to the year's bounds. */
export function monthlyPeriods(
  bounds: FiscalYearBounds,
): readonly { start: IsoDate; end: IsoDate }[] {
  const out: { start: IsoDate; end: IsoDate }[] = [];
  let cursor = bounds.startDate;
  while (compareIsoDates(cursor, bounds.endDate) <= 0) {
    const monthEnd = endOfMonth(cursor);
    const end = compareIsoDates(monthEnd, bounds.endDate) > 0 ? bounds.endDate : monthEnd;
    out.push({ start: cursor, end });
    cursor = addDays(end, 1);
  }
  return out;
}

export function periodContaining<P extends { startDate: IsoDate; endDate: IsoDate }>(
  periods: readonly P[],
  date: IsoDate,
): P | null {
  return periods.find((period) => isWithin(date, period.startDate, period.endDate)) ?? null;
}

export function periodsOverlapping<P extends { startDate: IsoDate; endDate: IsoDate }>(
  periods: readonly P[],
  from: IsoDate,
  to: IsoDate,
): P[] {
  return periods.filter((period) => period.startDate <= to && period.endDate >= from);
}

/** open -lock-> locked, locked -unlock-> open; anything else is an invalid transition. */
export function transitionPeriod(
  from: PeriodStatus,
  event: 'lock' | 'unlock',
): Result<PeriodStatus> {
  if (from === 'open' && event === 'lock') return ok('locked');
  if (from === 'locked' && event === 'unlock') return ok('open');
  return err(CommonErrors.InvalidStateTransition({ from, event, entity: 'period' }));
}

export function transitionFiscalYear(
  from: FiscalYearStatus,
  event: 'close',
): Result<FiscalYearStatus> {
  if (from === 'open' && event === 'close') return ok('closed');
  return err(CommonErrors.InvalidStateTransition({ from, event, entity: 'fiscal_year' }));
}
