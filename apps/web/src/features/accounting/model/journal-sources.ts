/**
 * Journal source types the posting rules and use cases write (accounting's `JOURNAL_SOURCE_TYPES`
 * and each rule's source type), offered as a filter on the journal list. Labels live under
 * `dashboard.accounting.sources`.
 */
export const JOURNAL_SOURCE_FILTERS = [
  'manual',
  'recurring',
  'reversal',
  'transfer',
  'opening_balance',
  'bank_statement',
  'depreciation',
  'fiscal_year_close',
  'invoice',
  'invoice_payment',
  'credit_note',
  'vendor_bill',
  'vendor_bill_payment',
  'expense',
  'inventory_issue',
  'goods_receipt',
  'payment_fee',
  'payment_refund',
  'voucher_redemption',
  'prize_fulfilment',
  'points_earned',
  'points_redeemed',
  'points_expired',
  'fixed_asset_purchase',
  'fixed_asset_disposal',
] as const;

export function isJournalSourceFilter(value: unknown): value is string {
  return typeof value === 'string' && (JOURNAL_SOURCE_FILTERS as readonly string[]).includes(value);
}
