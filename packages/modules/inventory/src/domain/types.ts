import { type BranchId, type Id } from '@pravah/kernel';

/** Catalog ids carry the catalog's brands, so values flow between the two modules without casts. */
export type ProductId = Id<'ProductId'>;
export type VariantId = Id<'VariantId'>;
/** Stock lives per location; a location is a branch of the organization. */
export type LocationId = BranchId;
export type MovementId = Id<'StockMovementId'>;
export type CostLayerId = Id<'CostLayerId'>;
export type BatchId = Id<'BatchId'>;
export type SerialId = Id<'SerialId'>;
export type TransferId = Id<'StockTransferId'>;
export type TransferLineId = Id<'StockTransferLineId'>;
export type ReservationId = Id<'StockReservationId'>;
export type LowStockAlertId = Id<'LowStockAlertId'>;

export const VALUATION_METHODS = ['fifo', 'weighted_average'] as const;
export type ValuationMethod = (typeof VALUATION_METHODS)[number];

/** Every reason stock can change. The sign of a movement follows its type (adjustments: either). */
export const MOVEMENT_TYPES = [
  'opening',
  'purchase',
  'sale',
  'adjustment',
  'damage',
  'transfer_out',
  'transfer_in',
  'return',
  'prize',
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** Documents stock can be issued against; also the `sourceType` of `InventoryIssued`. */
export const ISSUE_REFERENCE_TYPES = ['invoice', 'order', 'prize'] as const;
export type IssueReferenceType = (typeof ISSUE_REFERENCE_TYPES)[number];

export const RECEIPT_REFERENCE_TYPES = ['goods_receipt', 'opening'] as const;
export type ReceiptReferenceType = (typeof RECEIPT_REFERENCE_TYPES)[number];

/** Documents that bring issued stock back; each reverses one kind of issue. */
export const RETURN_REFERENCE_TYPES = ['credit_note', 'invoice_void', 'order_return'] as const;
export type ReturnReferenceType = (typeof RETURN_REFERENCE_TYPES)[number];

export const RESERVATION_REFERENCE_TYPES = ['order', 'sales_order'] as const;
export type ReservationReferenceType = (typeof RESERVATION_REFERENCE_TYPES)[number];

export const ADJUSTMENT_KINDS = ['adjustment', 'damage'] as const;
export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number];

/** Reference types stock movements carry besides the document types above. */
export const INTERNAL_REFERENCE_TYPES = [
  'adjustment',
  'transfer',
  'transfer_receipt',
  'transfer_cancel',
] as const;

export const REFERENCE_TYPES = [
  ...ISSUE_REFERENCE_TYPES,
  ...RECEIPT_REFERENCE_TYPES,
  ...RETURN_REFERENCE_TYPES,
  ...INTERNAL_REFERENCE_TYPES,
] as const;
export type ReferenceType = (typeof REFERENCE_TYPES)[number];

export const SERIAL_STATUSES = [
  'in_stock',
  'sold',
  'returned',
  'transferred',
  'written_off',
] as const;
export type SerialStatus = (typeof SERIAL_STATUSES)[number];

export const TRANSFER_STATUSES = ['draft', 'dispatched', 'received', 'cancelled'] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export const RESERVATION_STATUSES = ['pending', 'active', 'released', 'consumed'] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

/** A document a stock operation is keyed by: the idempotency key of issues, receipts and returns. */
export interface StockReference<T extends string = ReferenceType> {
  readonly type: T;
  readonly id: string;
}

/** Hard caps shared by contracts, domain validation and the SQL functions. */
export const INVENTORY_LIMITS = {
  maxLines: 200,
  maxReasonLength: 500,
  maxNotesLength: 1000,
  maxBatchNumberLength: 64,
  maxSerialLength: 100,
  maxSerialsPerLine: 1000,
  maxExpiryAlertDays: 365,
  maxReportDays: 3650,
  maxLookupIds: 200,
  /** 10^12 scaled = one billion units: far above any shop, far below bigint and JSON limits. */
  maxQuantityScaled: 1_000_000_000_000n,
  /** Unit costs stay exact as JSON numbers (2^53 - 1) like the catalog's prices. */
  maxUnitCostMinor: 9_007_199_254_740_991n,
} as const;

/** Plan features (kernel vocabulary) this context gates on. */
export const INVENTORY_FEATURES = {
  basic: 'inventory.basic',
  full: 'inventory.full',
  advanced: 'inventory.advanced',
} as const;
