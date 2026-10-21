/**
 * Calendar arithmetic shared by the TypeScript aggregate and the SQL functions. Both must agree
 * exactly, so every rule here is mirrored by `billing_add_cycle` / `app.fiscal_year` in the migration.
 */
export const BILLING_CYCLES = ['month', 'year'] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

export const DAY_MS = 86_400_000;

/** Days in the payment grace period after a failed renewal payment and before an invoice is overdue. */
export const DEFAULT_GRACE_DAYS = 7;

export function isBillingCycle(value: unknown): value is BillingCycle {
  return value === 'month' || value === 'year';
}

function daysInUtcMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/**
 * Adds one billing cycle in UTC the way Postgres adds `interval '1 month'` / `interval '1 year'`:
 * the day of month is clamped to the last day of the target month (Jan 31 + 1 month = Feb 28).
 */
export function addBillingCycle(from: Date, cycle: BillingCycle, count = 1): Date {
  const year = from.getUTCFullYear();
  const month = from.getUTCMonth();
  const targetYear = cycle === 'year' ? year + count : year + Math.floor((month + count) / 12);
  const targetMonth = cycle === 'year' ? month : (((month + count) % 12) + 12) % 12;
  const day = Math.min(from.getUTCDate(), daysInUtcMonth(targetYear, targetMonth));
  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      day,
      from.getUTCHours(),
      from.getUTCMinutes(),
      from.getUTCSeconds(),
      from.getUTCMilliseconds(),
    ),
  );
}

export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * DAY_MS);
}

/** Whole days from `from` to `to`, rounding any started day up; never negative. */
export function daysBetweenCeil(from: Date, to: Date): number {
  const ms = to.getTime() - from.getTime();
  return ms <= 0 ? 0 : Math.ceil(ms / DAY_MS);
}

/** Indian fiscal year label of a UTC date, same as `app.fiscal_year`: 2026-04-01 -> '2026-27'. */
export function fiscalYearLabel(date: Date, startMonth = 4): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const startYear = month >= startMonth ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}
