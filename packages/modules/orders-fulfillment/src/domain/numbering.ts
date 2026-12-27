import { localDateTime } from './local-time';
import { ORDER_SERIES } from './types';

/**
 * Indian fiscal year label of a moment in the organization's time zone (`2026-04-01` → `2026-27`),
 * the rule of the foundation's `app.fiscal_year` applied to the local date, as `orders_place` does.
 */
export function fiscalYearOf(at: Date, timeZone: string, startMonth = 4): string {
  const [year = 1970, month = 1] = localDateTime(at, timeZone).date.split('-').map(Number);
  const start = month >= startMonth ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Gapless order numbers per organization and fiscal year: `ORD/2026-27/0001`. */
export function orderNumber(fiscalYear: string, sequence: number): string {
  return `${ORDER_SERIES.prefix}/${fiscalYear}/${String(sequence).padStart(ORDER_SERIES.padding, '0')}`;
}
