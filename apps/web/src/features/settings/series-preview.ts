import { type SeriesFormat } from '@pravah/organizations';

/**
 * Document-number previews for the settings page. The numbering service
 * (`app.next_document_number`) formats numbers as `PREFIX/<fiscal year>/<zero-padded number>`, so
 * the preview applies the same rule to the series being edited.
 */

function partsIn(now: Date, timeZone: string): { readonly year: number; readonly month: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'numeric',
    timeZone,
  }).formatToParts(now);
  const value = (type: 'year' | 'month') =>
    Number(parts.find((part) => part.type === type)?.value ?? Number.NaN);
  return { year: value('year'), month: value('month') };
}

/**
 * The fiscal year an instant falls in, in the organization's time zone: "2026-27" for a year
 * that starts in April (India), "2026" for a calendar year.
 */
export function fiscalYearLabel(now: Date, startMonth: number, timeZone: string): string {
  const { year, month } = partsIn(now, timeZone);
  if (startMonth === 1) return String(year);
  const startYear = month >= startMonth ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

/** "INV/2026-27/0001": what the first (or `sequence`-th) document of a series will be called. */
export function previewDocumentNumber(
  format: Pick<SeriesFormat, 'prefix' | 'padding'>,
  fiscalYear: string,
  sequence = 1,
): string {
  const prefix = format.prefix.trim().toUpperCase();
  const padding = Math.min(Math.max(Math.trunc(format.padding) || 1, 1), 8);
  return `${prefix}/${fiscalYear}/${String(sequence).padStart(padding, '0')}`;
}
