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
import { lineValue } from './amounts';
import { PurchasingErrors } from './errors';
import {
  checkTaxConsistency,
  documentTotals,
  type DocumentTotals,
  type TaxBreakupEntry,
} from './taxes';
import {
  PURCHASING_LIMITS,
  type BillLineKind,
  type DebitNoteId,
  type DebitNoteLineId,
  type DebitNoteReason,
  type GoodsReceiptLineId,
  type LocationId,
  type ProductId,
  type SupplyType,
  type VariantId,
  type VendorBillId,
  type VendorBillLineId,
  type VendorId,
} from './types';
import { applyDebit, type VendorBillLine, type VendorBillProps } from './vendor-bill';

export interface DebitNoteLine {
  readonly id: DebitNoteLineId;
  readonly lineNo: number;
  readonly billLineId: VendorBillLineId;
  readonly kind: BillLineKind;
  readonly goodsReceiptLineId: GoodsReceiptLineId | null;
  readonly productId: ProductId | null;
  readonly variantId: VariantId | null;
  readonly expenseCategoryKey: string | null;
  readonly description: string;
  /** Null for a value-only debit (price difference, discount). */
  readonly quantity: Quantity | null;
  /** Goods sent back to the vendor (they leave stock through inventory); null when none. */
  readonly returnedQuantity: Quantity | null;
  /** Where the returned goods leave from: the location of the receipt that brought them in. */
  readonly locationId: LocationId | null;
  readonly taxRateBasisPoints: number;
  readonly cessBasisPoints: number;
  readonly supplyType: SupplyType;
  readonly taxableAmount: Money;
  readonly taxAmount: Money;
}

export interface DebitNoteProps {
  readonly id: DebitNoteId;
  readonly organizationId: OrganizationId;
  /** Assigned when the note is issued (`DN/2026-27/0001`). */
  readonly number: string | null;
  readonly billId: VendorBillId;
  readonly vendorId: VendorId;
  readonly issuedAt: Date;
  readonly reason: DebitNoteReason;
  readonly notes: string | null;
  readonly reverseCharge: boolean;
  readonly currency: string;
  readonly lines: readonly DebitNoteLine[];
  readonly taxBreakup: readonly TaxBreakupEntry[];
  /** `amountPayable` is what the note takes off the bill's outstanding amount. */
  readonly totals: DocumentTotals;
  readonly createdAt: Date;
}

/** One requested line: a quantity of the bill line (priced at its unit cost) or a value. */
export interface DebitRequest {
  readonly billLineId: VendorBillLineId;
  readonly quantity: Quantity | null;
  readonly amount: Money | null;
}

/** A line before tax: the application prices its tax with the bill's tax context. */
export interface DebitLinePlan {
  readonly billLine: VendorBillLine;
  readonly quantity: Quantity | null;
  readonly returnedQuantity: Quantity | null;
  readonly taxableAmount: Money;
}

/**
 * Turns requests into priced lines. A quantity is valued at the bill line's unit cost; a return
 * sends that quantity back and is only possible on stock lines. Caps are enforced when the note is
 * built against the bill (`buildDebitNote`).
 */
export function planDebitNote(
  bill: VendorBillProps,
  requests: readonly DebitRequest[],
  returnGoods: boolean,
): Result<readonly DebitLinePlan[], DomainError> {
  if (requests.length === 0) return err(PurchasingErrors.EmptyDocument());
  if (requests.length > PURCHASING_LIMITS.maxLines)
    return err(CommonErrors.ValidationFailed({ field: 'lines', max: PURCHASING_LIMITS.maxLines }));
  const seen = new Set<string>();
  const plans: DebitLinePlan[] = [];
  for (const request of requests) {
    if (seen.has(request.billLineId))
      return err(CommonErrors.ValidationFailed({ field: 'billLineId', reason: 'repeated' }));
    seen.add(request.billLineId);
    const line = bill.lines.find((l) => l.id === request.billLineId);
    if (line === undefined)
      return err(PurchasingErrors.LineNotFound({ lineId: request.billLineId }));
    if ((request.quantity === null) === (request.amount === null))
      return err(
        CommonErrors.ValidationFailed({
          field: 'quantity',
          reason: 'give a quantity or an amount',
        }),
      );
    if (returnGoods && (line.kind !== 'inventory' || request.quantity === null))
      return err(PurchasingErrors.ReturnNotStock({ lineId: line.id }));
    let taxable: Money;
    if (request.quantity !== null) {
      if (line.quantity === null || line.unitCost === null)
        return err(
          PurchasingErrors.DebitQuantityExceeded({ lineId: line.id, reason: 'amount line' }),
        );
      if (!request.quantity.isPositive() || request.quantity.unit !== line.quantity.unit)
        return err(CommonErrors.ValidationFailed({ field: 'quantity', lineId: line.id }));
      taxable = lineValue(line.unitCost, request.quantity);
    } else {
      taxable = request.amount ?? line.taxableAmount;
      if (!taxable.isPositive() || taxable.currency.code !== bill.currency)
        return err(CommonErrors.ValidationFailed({ field: 'amount', lineId: line.id }));
    }
    plans.push({
      billLine: line,
      quantity: request.quantity,
      returnedQuantity: returnGoods ? request.quantity : null,
      taxableAmount: taxable,
    });
  }
  return ok(plans);
}

export interface DebitNoteDraft {
  readonly id: DebitNoteId;
  readonly organizationId: OrganizationId;
  readonly bill: VendorBillProps;
  readonly lines: readonly (DebitLinePlan & {
    readonly id: DebitNoteLineId;
    readonly taxAmount: Money;
    readonly locationId: LocationId | null;
  })[];
  readonly taxBreakup: readonly TaxBreakupEntry[];
  readonly reason: DebitNoteReason;
  readonly notes: string | null;
  readonly issuedAt: Date;
  readonly now: Date;
}

/**
 * Builds the note and the bill it reduces in one step, so the caps (per line quantity and value,
 * and the bill's outstanding amount) are checked exactly where the bill changes.
 */
export function buildDebitNote(
  draft: DebitNoteDraft,
): Result<{ readonly note: DebitNoteProps; readonly bill: VendorBillProps }, DomainError> {
  const { bill } = draft;
  if (draft.issuedAt < bill.billDate)
    return err(
      CommonErrors.ValidationFailed({ field: 'issuedAt', reason: 'before the bill date' }),
    );
  const lines: DebitNoteLine[] = draft.lines.map((plan, index) => ({
    id: plan.id,
    lineNo: index + 1,
    billLineId: plan.billLine.id,
    kind: plan.billLine.kind,
    goodsReceiptLineId: plan.billLine.goodsReceiptLineId,
    productId: plan.billLine.productId,
    variantId: plan.billLine.variantId,
    expenseCategoryKey: plan.billLine.expenseCategoryKey,
    description: plan.billLine.description,
    quantity: plan.quantity,
    returnedQuantity: plan.returnedQuantity,
    locationId: plan.returnedQuantity === null ? null : plan.locationId,
    taxRateBasisPoints: plan.billLine.taxRateBasisPoints,
    cessBasisPoints: plan.billLine.cessBasisPoints,
    supplyType: plan.billLine.supplyType,
    taxableAmount: plan.taxableAmount,
    taxAmount: plan.taxAmount,
  }));
  if (lines.some((l) => l.returnedQuantity !== null && l.locationId === null))
    return err(
      PurchasingErrors.ReturnNotStock({ reason: 'returned goods need their receipt location' }),
    );
  const reverseCharge = bill.taxContext.reverseCharge;
  const totals = documentTotals(lines, bill.currency, reverseCharge);
  const consistent = checkTaxConsistency(lines, draft.taxBreakup, totals, reverseCharge);
  if (!consistent.ok) return consistent;
  const updated = applyDebit(
    bill,
    lines.map((l) => ({
      lineId: l.billLineId,
      quantity: l.quantity,
      taxableAmount: l.taxableAmount,
      taxAmount: l.taxAmount,
    })),
    totals.amountPayable,
    draft.now,
  );
  if (!updated.ok) return updated;
  const notes = draft.notes === null || draft.notes.trim() === '' ? null : draft.notes.trim();
  return ok({
    note: {
      id: draft.id,
      organizationId: draft.organizationId,
      number: null,
      billId: bill.id,
      vendorId: bill.vendorId,
      issuedAt: draft.issuedAt,
      reason: draft.reason,
      notes,
      reverseCharge,
      currency: bill.currency,
      lines,
      taxBreakup: draft.taxBreakup,
      totals,
      createdAt: draft.now,
    },
    bill: updated.value,
  });
}

/** Lines whose goods physically go back to the vendor. */
export function returnedLines(note: DebitNoteProps): readonly DebitNoteLine[] {
  return note.lines.filter((l) => l.returnedQuantity !== null);
}
