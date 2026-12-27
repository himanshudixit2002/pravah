import { DEFAULT_TIMEZONE } from '@pravah/kernel';
import { type RoundingPolicy } from './tax-computation';

/** Document series this module numbers through `app.next_document_number`. */
export const SALES_SERIES = [
  'invoice',
  'proforma',
  'quotation',
  'sales_order',
  'credit_note',
  'challan',
] as const;
export type SalesSeries = (typeof SALES_SERIES)[number];

export interface SeriesFormat {
  readonly prefix: string;
  readonly padding: number;
}

/**
 * The organization settings sales reads (organizations owns them: `organization_settings` and the
 * organization row). Read through `SalesSettingsSource`.
 */
export interface SalesSettings {
  readonly currency: string;
  readonly timezone: string;
  readonly fiscalStartMonth: number;
  /** GST state code of the business registration; null until set. */
  readonly supplierStateCode: string | null;
  readonly gstin: string | null;
  readonly isComposition: boolean;
  readonly roundingPolicy: RoundingPolicy;
  readonly defaultDueDays: number;
  /** Late fee per month in basis points of the outstanding amount; null disables late fees. */
  readonly lateFeeBasisPoints: number | null;
  readonly terms: string | null;
  readonly series: Readonly<Record<SalesSeries, SeriesFormat>>;
}

const DEFAULT_PREFIXES: Readonly<Record<SalesSeries, string>> = {
  invoice: 'INV',
  proforma: 'PI',
  quotation: 'QTN',
  sales_order: 'SO',
  credit_note: 'CN',
  challan: 'DC',
};

export function defaultSeries(): Record<SalesSeries, SeriesFormat> {
  const out = {} as Record<SalesSeries, SeriesFormat>;
  for (const key of SALES_SERIES) out[key] = { prefix: DEFAULT_PREFIXES[key], padding: 4 };
  return out;
}

export function defaultSalesSettings(patch: Partial<SalesSettings> = {}): SalesSettings {
  return {
    currency: 'INR',
    timezone: DEFAULT_TIMEZONE,
    fiscalStartMonth: 4,
    supplierStateCode: null,
    gstin: null,
    isComposition: false,
    roundingPolicy: 'invoice',
    defaultDueDays: 30,
    lateFeeBasisPoints: null,
    terms: null,
    series: defaultSeries(),
    ...patch,
  };
}

/** `INV/2026-27/0042`: the same format `app.next_document_number` produces. */
export function formatDocumentNumber(format: SeriesFormat, fiscalYear: string, n: number): string {
  return `${format.prefix}/${fiscalYear}/${String(n).padStart(format.padding, '0')}`;
}
