import {
  CommonErrors,
  err,
  ok,
  type DomainError,
  type Money,
  type OrganizationId,
  type Quantity,
  type Result,
} from '@pravah/kernel';
import { lineValue, sumMoney } from './amounts';
import { compareIsoDates, type IsoDate } from './dates';
import { PurchasingErrors } from './errors';
import { type PurchaseOrderProps, type ReceivedAgainstLine } from './purchase-order';
import {
  PURCHASING_LIMITS,
  type GoodsReceiptId,
  type GoodsReceiptLineId,
  type LocationId,
  type ProductId,
  type PurchaseOrderId,
  type PurchaseOrderLineId,
  type VariantId,
  type VendorId,
} from './types';

/** Batch facts for inventory (`inventory.advanced`); expiry drives FEFO picking there. */
export interface ReceiptBatch {
  readonly batchNumber: string;
  readonly expiryDate: IsoDate | null;
  readonly manufacturedDate: IsoDate | null;
}

export interface GoodsReceiptLine {
  readonly id: GoodsReceiptLineId;
  readonly lineNo: number;
  readonly purchaseOrderLineId: PurchaseOrderLineId | null;
  readonly productId: ProductId;
  readonly variantId: VariantId;
  readonly description: string;
  readonly hsnSac: string | null;
  readonly quantity: Quantity;
  readonly unitCost: Money;
  /** `unitCost x quantity`, the amount accounting debits to inventory against GRNI. */
  readonly value: Money;
  readonly batch: ReceiptBatch | null;
  /** How much of the line vendor bills already cover (3-way match: billed never exceeds received). */
  readonly billedQuantity: Quantity;
  /** How much went back to the vendor through debit notes. */
  readonly returnedQuantity: Quantity;
}

export interface GoodsReceiptProps {
  readonly id: GoodsReceiptId;
  readonly organizationId: OrganizationId;
  /** Assigned by the repository when the receipt is recorded (`GRN/2026-27/0001`). */
  readonly number: string | null;
  readonly vendorId: VendorId;
  readonly purchaseOrderId: PurchaseOrderId | null;
  readonly locationId: LocationId;
  readonly receivedAt: Date;
  /** The vendor's delivery challan or invoice reference. */
  readonly vendorReference: string | null;
  readonly notes: string | null;
  readonly currency: string;
  readonly lines: readonly GoodsReceiptLine[];
  readonly totalValue: Money;
  readonly createdAt: Date;
}

export interface ReceiptLineDraft {
  readonly id: GoodsReceiptLineId;
  readonly purchaseOrderLineId: PurchaseOrderLineId | null;
  readonly productId: ProductId;
  readonly variantId: VariantId;
  readonly description: string;
  readonly hsnSac: string | null;
  readonly quantity: Quantity;
  readonly unitCost: Money;
  readonly batch: ReceiptBatch | null;
}

export interface ReceiptDraft {
  readonly id: GoodsReceiptId;
  readonly organizationId: OrganizationId;
  readonly vendorId: VendorId;
  readonly purchaseOrderId: PurchaseOrderId | null;
  readonly locationId: LocationId;
  readonly receivedAt: Date;
  readonly vendorReference: string | null;
  readonly notes: string | null;
  readonly currency: string;
  readonly lines: readonly ReceiptLineDraft[];
  readonly now: Date;
}

function checkBatch(batch: ReceiptBatch | null, lineNo: number): Result<void, DomainError> {
  if (batch === null) return ok();
  const number = batch.batchNumber.trim();
  if (number.length === 0 || number.length > 64)
    return err(CommonErrors.ValidationFailed({ field: 'batch.batchNumber', lineNo }));
  if (
    batch.expiryDate !== null &&
    batch.manufacturedDate !== null &&
    compareIsoDates(batch.expiryDate, batch.manufacturedDate) < 0
  ) {
    return err(CommonErrors.ValidationFailed({ field: 'batch.expiryDate', lineNo }));
  }
  return ok();
}

export function buildGoodsReceipt(draft: ReceiptDraft): Result<GoodsReceiptProps, DomainError> {
  if (draft.lines.length === 0) return err(PurchasingErrors.EmptyDocument());
  if (draft.lines.length > PURCHASING_LIMITS.maxLines)
    return err(CommonErrors.ValidationFailed({ field: 'lines', max: PURCHASING_LIMITS.maxLines }));
  const lines: GoodsReceiptLine[] = [];
  for (const [index, line] of draft.lines.entries()) {
    const lineNo = index + 1;
    if (!line.quantity.isPositive() || line.quantity.scaled > PURCHASING_LIMITS.maxQuantityScaled)
      return err(CommonErrors.ValidationFailed({ field: 'quantity', lineNo }));
    if (line.unitCost.isNegative())
      return err(CommonErrors.ValidationFailed({ field: 'unitCost', lineNo }));
    if (line.unitCost.currency.code !== draft.currency)
      return err(PurchasingErrors.CurrencyMismatch({ lineNo }));
    const batch = checkBatch(line.batch, lineNo);
    if (!batch.ok) return batch;
    const zero = line.quantity.subtract(line.quantity);
    lines.push({
      ...line,
      lineNo,
      batch:
        line.batch === null ? null : { ...line.batch, batchNumber: line.batch.batchNumber.trim() },
      value: lineValue(line.unitCost, line.quantity),
      billedQuantity: zero,
      returnedQuantity: zero,
    });
  }
  return ok({
    id: draft.id,
    organizationId: draft.organizationId,
    number: null,
    vendorId: draft.vendorId,
    purchaseOrderId: draft.purchaseOrderId,
    locationId: draft.locationId,
    receivedAt: draft.receivedAt,
    vendorReference: draft.vendorReference,
    notes: draft.notes,
    currency: draft.currency,
    lines,
    totalValue: sumMoney(
      lines.map((l) => l.value),
      draft.currency,
    ),
    createdAt: draft.now,
  });
}

/**
 * A receipt against an order must come from the order's vendor, and every line must name a line
 * of that order with the same variant; standalone receipts may not reference order lines.
 */
export function matchReceiptToOrder(
  receipt: GoodsReceiptProps,
  order: PurchaseOrderProps | null,
): Result<readonly ReceivedAgainstLine[], DomainError> {
  if (order === null) {
    if (receipt.lines.some((l) => l.purchaseOrderLineId !== null))
      return err(PurchasingErrors.PurchaseOrderNotFound({ reason: 'lines reference an order' }));
    return ok([]);
  }
  if (order.vendorId !== receipt.vendorId)
    return err(PurchasingErrors.VendorMismatch({ purchaseOrderId: order.id }));
  const against: ReceivedAgainstLine[] = [];
  for (const line of receipt.lines) {
    if (line.purchaseOrderLineId === null) continue;
    const orderLine = order.lines.find((l) => l.id === line.purchaseOrderLineId);
    if (orderLine?.variantId !== line.variantId)
      return err(PurchasingErrors.LineNotFound({ lineId: line.purchaseOrderLineId }));
    against.push({ lineId: orderLine.id, quantity: line.quantity });
  }
  return ok(against);
}

/** Received and not billed yet. */
export function unbilledQuantity(line: GoodsReceiptLine): Quantity {
  return line.quantity.subtract(line.billedQuantity);
}
