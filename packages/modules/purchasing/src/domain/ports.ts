import {
  type AsyncResult,
  type Money,
  type OrganizationId,
  type Page,
  type Quantity,
  type UnitCode,
  type UserId,
} from '@pravah/kernel';
import { type IsoDate } from './dates';
import { type DebitNoteProps } from './debit-note';
import { type ExpenseProps } from './expense';
import { type ExpenseCategoryProps } from './expense-category';
import { type GoodsReceiptLine, type GoodsReceiptProps } from './goods-receipt';
import { type PayablesSummary } from './payables';
import { type VendorPaymentProps } from './payment';
import { type PurchaseOrderProps } from './purchase-order';
import { type RecurringExpenseProps } from './recurring-expense';
import {
  type DebitNoteId,
  type ExpenseId,
  type GoodsReceiptId,
  type GoodsReceiptLineId,
  type LocationId,
  type ProductId,
  type PurchaseOrderId,
  type PurchaseOrderStatus,
  type RecurringExpenseId,
  type VariantId,
  type VendorBillId,
  type VendorBillStatus,
  type VendorId,
} from './types';
import { type DueReminderStage, type VendorBillProps } from './vendor-bill';
import { type VendorProps } from './vendor';

/**
 * Who writes and why, passed to every unit-of-work method: the in-memory adapters stamp events
 * with it, the SQL functions read the actor from the JWT and take the correlation and idempotency
 * keys as arguments.
 */
export interface WriteMeta {
  readonly at: Date;
  readonly actorId: UserId | null;
  readonly correlationId: string;
  /** A retried call with the same key is a no-op that returns the first result. */
  readonly idempotencyKey: string | null;
}

export interface ListRequest {
  readonly organizationId: OrganizationId;
  readonly limit: number;
  readonly cursor: string | null;
}

export interface VendorListQuery extends ListRequest {
  /** Matches name, legal name, GSTIN, phone or email (case-insensitive substring). */
  readonly search: string | null;
  readonly includeArchived: boolean;
}

export interface VendorRepository {
  /** Fails with `PURCHASING_VENDOR_GSTIN_TAKEN` when a live vendor already has the GSTIN. */
  insert(vendor: VendorProps): AsyncResult<VendorProps>;
  /** Optimistic concurrency on `version`; returns the stored vendor with the bumped version. */
  save(vendor: VendorProps): AsyncResult<VendorProps>;
  findById(organizationId: OrganizationId, id: VendorId): AsyncResult<VendorProps | null>;
  findByIds(
    organizationId: OrganizationId,
    ids: readonly VendorId[],
  ): AsyncResult<readonly VendorProps[]>;
  /** Ordered by name then id (keyset). */
  list(query: VendorListQuery): AsyncResult<Page<VendorProps>>;
}

export interface PurchaseOrderListQuery extends ListRequest {
  readonly statuses: readonly PurchaseOrderStatus[] | null;
  readonly vendorId: VendorId | null;
}

export interface PurchaseOrderRepository {
  /** Assigns the `PO` number in the same transaction (gapless series). */
  create(order: PurchaseOrderProps, meta: WriteMeta): AsyncResult<PurchaseOrderProps>;
  /** Draft edits and status changes; optimistic concurrency on `version`. */
  save(order: PurchaseOrderProps, meta: WriteMeta): AsyncResult<PurchaseOrderProps>;
  findById(
    organizationId: OrganizationId,
    id: PurchaseOrderId,
  ): AsyncResult<PurchaseOrderProps | null>;
  /** Newest order first (keyset on `orderedAt`, `id`). */
  list(query: PurchaseOrderListQuery): AsyncResult<Page<PurchaseOrderProps>>;
}

export interface ReceiptListQuery extends ListRequest {
  readonly vendorId: VendorId | null;
  readonly purchaseOrderId: PurchaseOrderId | null;
}

export interface ReceiptLineView {
  readonly receiptId: GoodsReceiptId;
  readonly receiptNumber: string;
  readonly vendorId: VendorId;
  readonly locationId: LocationId;
  readonly line: GoodsReceiptLine;
}

export interface RecordedReceipt {
  readonly receipt: GoodsReceiptProps;
  /** The order after the receipt was booked against it. */
  readonly order: PurchaseOrderProps | null;
}

export interface GoodsReceiptRepository {
  /**
   * Unit of work: assigns the `GRN` number, books the quantities against the order under a row lock
   * (never above what is open; the order moves to partially received or received), puts the stock
   * in through inventory (`inventory_receive`, idempotent per receipt) and appends `GoodsReceived`.
   */
  record(receipt: GoodsReceiptProps, meta: WriteMeta): AsyncResult<RecordedReceipt>;
  findById(
    organizationId: OrganizationId,
    id: GoodsReceiptId,
  ): AsyncResult<GoodsReceiptProps | null>;
  findLines(
    organizationId: OrganizationId,
    lineIds: readonly GoodsReceiptLineId[],
  ): AsyncResult<readonly ReceiptLineView[]>;
  list(query: ReceiptListQuery): AsyncResult<Page<GoodsReceiptProps>>;
}

export type BillDueFilter = 'overdue' | 'due_soon';

export interface BillListQuery extends ListRequest {
  readonly statuses: readonly VendorBillStatus[] | null;
  readonly vendorId: VendorId | null;
  readonly due: BillDueFilter | null;
  readonly dueSoonDays: number;
  readonly asOf: Date;
}

export interface VendorBillRepository {
  /** Creates or replaces a draft (no number, no stock or ledger effect). */
  saveDraft(bill: VendorBillProps, meta: WriteMeta): AsyncResult<VendorBillProps>;
  /**
   * Unit of work: records a new bill or a stored draft (`bill.status === 'recorded'`), assigns the
   * `BILL` number, books the billed quantities on the goods receipt lines (never above what was
   * received) and appends `VendorBillRecorded`. A recorded bill repeating a vendor invoice number
   * fails with `PURCHASING_DUPLICATE_VENDOR_INVOICE`.
   */
  record(bill: VendorBillProps, meta: WriteMeta): AsyncResult<VendorBillProps>;
  /**
   * Unit of work: stores the void (optimistic concurrency on `version`), releases the billed receipt
   * quantities and appends `VendorBillVoided` when the bill had been recorded.
   */
  void(bill: VendorBillProps, meta: WriteMeta): AsyncResult<VendorBillProps>;
  findById(organizationId: OrganizationId, id: VendorBillId): AsyncResult<VendorBillProps | null>;
  findByIds(
    organizationId: OrganizationId,
    ids: readonly VendorBillId[],
  ): AsyncResult<readonly VendorBillProps[]>;
  /** Recorded or partly paid bills of a vendor with something outstanding. */
  openBillsOfVendor(
    organizationId: OrganizationId,
    vendorId: VendorId,
  ): AsyncResult<readonly VendorBillProps[]>;
  /** Newest bill first (keyset on `billDate`, `id`). */
  list(query: BillListQuery): AsyncResult<Page<VendorBillProps>>;
  payablesSummary(
    organizationId: OrganizationId,
    asOf: Date,
    dueSoonDays: number,
    topVendors: number,
  ): AsyncResult<PayablesSummary>;
}

export interface PaymentListQuery extends ListRequest {
  readonly vendorId: VendorId | null;
  readonly billId: VendorBillId | null;
}

export interface RecordedPayment {
  readonly payments: readonly VendorPaymentProps[];
  readonly bills: readonly VendorBillProps[];
}

export interface VendorPaymentRepository {
  /**
   * Unit of work: one payment row per allocation (sharing a group id), each bill's paid amount and
   * status under a row lock (an overpayment fails with `PURCHASING_OVERPAYMENT`), and one
   * `VendorBillPaid` per row.
   */
  record(payments: readonly VendorPaymentProps[], meta: WriteMeta): AsyncResult<RecordedPayment>;
  /** Newest first (keyset on `paidAt`, `id`). */
  list(query: PaymentListQuery): AsyncResult<Page<VendorPaymentProps>>;
}

export interface DebitNoteListQuery extends ListRequest {
  readonly billId: VendorBillId | null;
  readonly vendorId: VendorId | null;
}

export interface IssuedDebitNote {
  readonly note: DebitNoteProps;
  readonly bill: VendorBillProps;
}

export interface DebitNoteRepository {
  /**
   * Unit of work: assigns the `DN` number, applies the note to the bill under a row lock (line
   * quantity and value caps, never above the outstanding amount), sends returned goods out of stock
   * through inventory and appends `DebitNoteIssued`.
   */
  issue(note: DebitNoteProps, meta: WriteMeta): AsyncResult<IssuedDebitNote>;
  findById(organizationId: OrganizationId, id: DebitNoteId): AsyncResult<DebitNoteProps | null>;
  list(query: DebitNoteListQuery): AsyncResult<Page<DebitNoteProps>>;
}

export interface ExpenseListQuery extends ListRequest {
  readonly categoryKey: string | null;
  readonly vendorId: VendorId | null;
  /** Inclusive lower and exclusive upper bound on `at`. */
  readonly from: Date | null;
  readonly to: Date | null;
}

export interface ExpenseCategoryTotal {
  readonly categoryKey: string;
  readonly count: number;
  readonly amount: Money;
  readonly taxAmount: Money;
  readonly total: Money;
}

export interface ExpenseRepository {
  /** Unit of work: assigns the `EXP` number and appends `ExpenseRecorded`. */
  record(expense: ExpenseProps, meta: WriteMeta): AsyncResult<ExpenseProps>;
  findById(organizationId: OrganizationId, id: ExpenseId): AsyncResult<ExpenseProps | null>;
  /** Newest first (keyset on `at`, `id`). */
  list(query: ExpenseListQuery): AsyncResult<Page<ExpenseProps>>;
  /** Totals per category for `[from, to)`, largest total first. */
  totalsByCategory(
    organizationId: OrganizationId,
    from: Date,
    to: Date,
  ): AsyncResult<readonly ExpenseCategoryTotal[]>;
}

export interface ExpenseCategoryRepository {
  /** Seeds the default categories the first time (idempotent) and returns every category. */
  ensureDefaults(organizationId: OrganizationId): AsyncResult<readonly ExpenseCategoryProps[]>;
  /** Fails with `PURCHASING_CATEGORY_KEY_TAKEN` on a duplicate key. */
  insert(category: ExpenseCategoryProps): AsyncResult<ExpenseCategoryProps>;
  findByKey(organizationId: OrganizationId, key: string): AsyncResult<ExpenseCategoryProps | null>;
}

/** What one run of a recurring template produced. */
export interface RecurringRun {
  readonly recurring: RecurringExpenseProps;
  readonly expense: ExpenseProps;
}

export interface RecurringExpenseRepository {
  insert(recurring: RecurringExpenseProps): AsyncResult<RecurringExpenseProps>;
  /** Pause / resume; optimistic concurrency on `version`. */
  save(recurring: RecurringExpenseProps): AsyncResult<RecurringExpenseProps>;
  findById(
    organizationId: OrganizationId,
    id: RecurringExpenseId,
  ): AsyncResult<RecurringExpenseProps | null>;
  list(organizationId: OrganizationId): AsyncResult<readonly RecurringExpenseProps[]>;
  /** Worker side: active templates with an occurrence due on or before their organization's `asOf`. */
  listDue(asOf: IsoDate | null, limit: number): AsyncResult<readonly RecurringExpenseProps[]>;
  /**
   * Unit of work (worker): records the occurrence as an expense (number, `ExpenseRecorded`) and
   * advances the schedule. A second run of the same occurrence is a no-op returning null.
   */
  recordOccurrence(
    recurring: RecurringExpenseProps,
    expense: ExpenseProps,
    meta: WriteMeta,
  ): AsyncResult<RecurringRun | null>;
}

/** A bill the reminders job announces. */
export interface DueReminder {
  readonly bill: VendorBillProps;
  readonly stage: DueReminderStage;
}

export interface PayablesReminderRepository {
  /**
   * Unit of work (worker): finds open bills due within `dueSoonDays` or overdue at `asOf` that were
   * not announced for that stage, stamps them and appends one `VendorBillDue` each.
   */
  remindDue(
    asOf: Date,
    dueSoonDays: number,
    limit: number,
    meta: WriteMeta,
  ): AsyncResult<readonly DueReminder[]>;
}

/** Product facts a purchase line freezes (from the catalog's snapshot). */
export interface ProductFacts {
  readonly productId: ProductId;
  readonly variantId: VariantId;
  readonly type: 'product' | 'service';
  /** "Masala Chai" or "T-shirt (M / Red)". */
  readonly name: string;
  readonly sku: string | null;
  readonly hsnSac: string | null;
  readonly unit: UnitCode;
  readonly taxRateBasisPoints: number;
  readonly cessBasisPoints: number;
  readonly costPrice: Money | null;
}

/** Port over the catalog: facts of active variants of the organization; unknown ids are absent. */
export interface ProductCatalog {
  snapshots(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<readonly ProductFacts[]>;
}

export interface BusinessProfile {
  /** The business's GST registration state (organization tax settings). */
  readonly stateCode: string | null;
  /** The default branch: where goods arrive when neither the receipt nor the order names one. */
  readonly defaultLocationId: LocationId | null;
}

/** Port: the facts purchasing needs about the business itself (organizations module data). */
export interface BusinessProfileSource {
  profile(organizationId: OrganizationId): AsyncResult<BusinessProfile>;
}

export interface StockMovementLine {
  readonly productId: ProductId;
  readonly variantId: VariantId;
  readonly locationId: LocationId;
  readonly quantity: Quantity;
  readonly unitCost: Money;
  readonly batchNumber: string | null;
  readonly expiryDate: IsoDate | null;
  readonly manufacturedDate: IsoDate | null;
}

/**
 * Port: stock movements purchasing causes. In production the SQL functions call inventory's
 * `inventory_receive` / `inventory_adjust` inside their own transaction, so the Supabase adapter
 * is a documented no-op; in memory the repositories call it as part of the same write.
 */
export interface InventoryGateway {
  /** Puts received goods into stock; idempotent per receipt. */
  receive(
    organizationId: OrganizationId,
    receiptId: GoodsReceiptId,
    lines: readonly StockMovementLine[],
    meta: WriteMeta,
  ): AsyncResult<void>;
  /** Takes goods returned to the vendor out of stock; idempotent per debit note. */
  returnToVendor(
    organizationId: OrganizationId,
    debitNoteId: DebitNoteId,
    reason: string,
    lines: readonly StockMovementLine[],
    meta: WriteMeta,
  ): AsyncResult<void>;
}
