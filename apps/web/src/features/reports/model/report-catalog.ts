import { type ReportKey } from '@/features/accounting/shared/paths';

/**
 * The report center's sections. Finance reports have dedicated pages (charts, drill-down); the
 * other registered reports open the generic runner with a form generated from their schema.
 */
export const REPORT_CATEGORIES = [
  'accounting',
  'sales',
  'inventory',
  'tax',
  'customers',
  'campaigns',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export interface DedicatedReport {
  readonly key: ReportKey;
  readonly category: ReportCategory;
}

/** Finance reports with their own page, in the order the center lists them. */
export const DEDICATED_REPORTS: readonly DedicatedReport[] = [
  { key: 'profit-and-loss', category: 'accounting' },
  { key: 'balance-sheet', category: 'accounting' },
  { key: 'cash-flow', category: 'accounting' },
  { key: 'trial-balance', category: 'accounting' },
  { key: 'general-ledger', category: 'accounting' },
  { key: 'day-book', category: 'accounting' },
  { key: 'expenses-by-category', category: 'accounting' },
  { key: 'receivables-aging', category: 'sales' },
  { key: 'payables-aging', category: 'accounting' },
  { key: 'sales-register', category: 'sales' },
  { key: 'purchase-register', category: 'accounting' },
  { key: 'tax-summary', category: 'tax' },
];

/** `sales.top-products` → `sales-top-products`: a message key without dots. */
export function reportMessageKey(reportId: string): string {
  return reportId.replace(/\./g, '-');
}
