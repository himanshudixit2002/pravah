/**
 * Indian fiscal year label of a date (`2026-04-01` → `2026-27`), the same rule as the
 * foundation's `app.fiscal_year`. The in-memory adapters use UTC dates; SQL uses the organization's
 * timezone, which only matters for documents created around midnight on 1 April.
 */
export function fiscalYearOf(at: Date, startMonth = 4): string {
  const year = at.getUTCFullYear();
  const month = at.getUTCMonth() + 1;
  const start = month >= startMonth ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Gapless transfer numbers per organization and fiscal year: `TRF/2026-27/0001`. */
export function transferNumber(fiscalYear: string, sequence: number): string {
  return `TRF/${fiscalYear}/${String(sequence).padStart(4, '0')}`;
}
