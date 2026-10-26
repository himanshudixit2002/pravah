import { type BranchId, type Id } from '@pravah/kernel';

export type VendorId = Id<'VendorId'>;
export type PurchaseOrderId = Id<'PurchaseOrderId'>;
export type PurchaseOrderLineId = Id<'PurchaseOrderLineId'>;
export type GoodsReceiptId = Id<'GoodsReceiptId'>;
export type GoodsReceiptLineId = Id<'GoodsReceiptLineId'>;
export type VendorBillId = Id<'VendorBillId'>;
export type VendorBillLineId = Id<'VendorBillLineId'>;
export type DebitNoteId = Id<'DebitNoteId'>;
export type DebitNoteLineId = Id<'DebitNoteLineId'>;
export type VendorPaymentId = Id<'VendorPaymentId'>;
export type ExpenseId = Id<'ExpenseId'>;
export type ExpenseCategoryId = Id<'ExpenseCategoryId'>;
export type RecurringExpenseId = Id<'RecurringExpenseId'>;
/** Catalog brands, so ids flow between the two modules without casts. */
export type ProductId = Id<'ProductId'>;
export type VariantId = Id<'VariantId'>;
/** Files are owned by the files module; purchasing stores ids only (receipt photos, bill scans). */
export type FileId = Id<'FileId'>;
/** Goods are received into a branch of the organization (inventory's location). */
export type LocationId = BranchId;
/** An accounting bank account (vendor payments) or ledger account (expenses), owned by accounting. */
export type MoneyAccountId = Id<'MoneyAccountId'>;

/** How a vendor charges GST; only registered vendors put input tax on their bills. */
export const GST_TREATMENTS = ['registered', 'composition', 'unregistered', 'overseas'] as const;
export type GstTreatment = (typeof GST_TREATMENTS)[number];

export const PURCHASE_ORDER_STATUSES = [
  'draft',
  'sent',
  'partially_received',
  'received',
  'closed',
  'cancelled',
] as const;
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

export const VENDOR_BILL_STATUSES = [
  'draft',
  'recorded',
  'partially_paid',
  'paid',
  'void',
] as const;
export type VendorBillStatus = (typeof VENDOR_BILL_STATUSES)[number];

/** What a bill line buys; decides the ledger account accounting debits (GRNI, expense, assets). */
export const BILL_LINE_KINDS = ['inventory', 'expense', 'asset'] as const;
export type BillLineKind = (typeof BILL_LINE_KINDS)[number];

/** GST supply classes a purchase line can carry (the tax module's vocabulary). */
export const SUPPLY_TYPES = ['taxable', 'exempt', 'nil_rated', 'non_gst'] as const;
export type SupplyType = (typeof SUPPLY_TYPES)[number];

export const DEBIT_NOTE_REASONS = [
  'return',
  'price_difference',
  'discount',
  'shortage',
  'damaged',
  'other',
] as const;
export type DebitNoteReason = (typeof DEBIT_NOTE_REASONS)[number];

/** Ways a business pays a vendor or an expense (a subset of the events catalog's methods). */
export const PAYMENT_METHODS = [
  'cash',
  'upi',
  'card',
  'netbanking',
  'bank_transfer',
  'cheque',
  'other',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const RECURRENCE_FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'yearly'] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];

/** Seeded per organization on first use (`purchasing_ensure_categories`); keys are stable. */
export const DEFAULT_EXPENSE_CATEGORIES = [
  { key: 'rent', name: 'Rent' },
  { key: 'salaries', name: 'Salaries' },
  { key: 'utilities', name: 'Utilities' },
  { key: 'marketing', name: 'Marketing' },
  { key: 'transport', name: 'Transport' },
  { key: 'software', name: 'Software' },
  { key: 'bank_charges', name: 'Bank charges' },
  { key: 'misc', name: 'Miscellaneous' },
] as const;

/** Gapless document series (foundation `app.next_document_number`): `PO/2026-27/0001`. */
export const DOCUMENT_SERIES = {
  purchaseOrder: 'PO',
  goodsReceipt: 'GRN',
  vendorBill: 'BILL',
  debitNote: 'DN',
  expense: 'EXP',
} as const;
export type DocumentSeries = (typeof DOCUMENT_SERIES)[keyof typeof DOCUMENT_SERIES];

/** Hard caps shared by contracts, domain validation and the SQL functions. */
export const PURCHASING_LIMITS = {
  maxLines: 200,
  maxAllocations: 50,
  maxNameLength: 200,
  maxTextLength: 500,
  maxNotesLength: 2000,
  maxReferenceLength: 64,
  maxPaymentTermsDays: 365,
  /** 10^12 scaled = one billion units: far above any shop, far below bigint and JSON limits. */
  maxQuantityScaled: 1_000_000_000_000n,
  /** Amounts stay exact as JSON numbers (2^53 - 1), like the catalog's prices. */
  maxAmountMinor: 9_007_199_254_740_991n,
  maxRateBasisPoints: 10_000,
  maxDueSoonDays: 30,
  maxRecurringCatchUp: 24,
  maxBatchSize: 500,
} as const;

/** Plan features (kernel vocabulary) this context gates on. */
export const PURCHASING_FEATURES = {
  stock: 'inventory.basic',
  batches: 'inventory.advanced',
  expenses: 'accounting.basic',
} as const;
