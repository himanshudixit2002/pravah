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
import { PurchasingErrors } from './errors';
import { defineStateMachine } from './state-machine';
import { type DocumentTotals, type TaxBreakupEntry } from './taxes';
import {
  PURCHASING_LIMITS,
  type LocationId,
  type ProductId,
  type PurchaseOrderId,
  type PurchaseOrderLineId,
  type PurchaseOrderStatus,
  type VariantId,
  type VendorId,
} from './types';

export type PurchaseOrderEvent = 'send' | 'receive_part' | 'receive_all' | 'close' | 'cancel';

/**
 * draft → sent → partially_received → received → closed, or cancelled before anything arrived.
 * A partly received order can be short-closed when the rest will never come.
 */
export const purchaseOrderMachine = defineStateMachine<PurchaseOrderStatus, PurchaseOrderEvent>({
  draft: { send: 'sent', cancel: 'cancelled' },
  sent: { receive_part: 'partially_received', receive_all: 'received', cancel: 'cancelled' },
  partially_received: {
    receive_part: 'partially_received',
    receive_all: 'received',
    close: 'closed',
  },
  received: { close: 'closed' },
  closed: {},
  cancelled: {},
});

export interface PurchaseOrderLine {
  readonly id: PurchaseOrderLineId;
  readonly lineNo: number;
  readonly productId: ProductId;
  readonly variantId: VariantId;
  readonly description: string;
  readonly hsnSac: string | null;
  readonly quantity: Quantity;
  readonly unitCost: Money;
  readonly taxRateBasisPoints: number;
  readonly cessBasisPoints: number;
  /** Estimates at order time; the vendor's bill decides the tax actually claimed. */
  readonly taxableAmount: Money;
  readonly taxAmount: Money;
  readonly receivedQuantity: Quantity;
}

export interface PurchaseOrderProps {
  readonly id: PurchaseOrderId;
  readonly organizationId: OrganizationId;
  /** Assigned by the repository on create (`PO/2026-27/0001`). */
  readonly number: string | null;
  readonly vendorId: VendorId;
  /** Where the goods are expected; the default location of receipts against the order. */
  readonly locationId: LocationId | null;
  readonly status: PurchaseOrderStatus;
  readonly orderedAt: Date;
  readonly expectedAt: Date | null;
  readonly currency: string;
  readonly notes: string | null;
  readonly lines: readonly PurchaseOrderLine[];
  readonly taxBreakup: readonly TaxBreakupEntry[];
  readonly totals: DocumentTotals;
  readonly sentAt: Date | null;
  readonly closedAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly cancelReason: string | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface PurchaseOrderContent {
  readonly vendorId: VendorId;
  readonly locationId: LocationId | null;
  readonly orderedAt: Date;
  readonly expectedAt: Date | null;
  readonly currency: string;
  readonly notes: string | null;
  readonly lines: readonly PurchaseOrderLine[];
  readonly taxBreakup: readonly TaxBreakupEntry[];
  readonly totals: DocumentTotals;
}

function checkContent(content: PurchaseOrderContent): Result<void, DomainError> {
  if (content.lines.length === 0) return err(PurchasingErrors.EmptyDocument());
  if (content.lines.length > PURCHASING_LIMITS.maxLines)
    return err(CommonErrors.ValidationFailed({ field: 'lines', max: PURCHASING_LIMITS.maxLines }));
  for (const line of content.lines) {
    if (!line.quantity.isPositive())
      return err(CommonErrors.ValidationFailed({ field: 'quantity', lineNo: line.lineNo }));
    if (line.unitCost.isNegative())
      return err(CommonErrors.ValidationFailed({ field: 'unitCost', lineNo: line.lineNo }));
    if (line.unitCost.currency.code !== content.currency)
      return err(PurchasingErrors.CurrencyMismatch({ lineNo: line.lineNo }));
  }
  if (content.expectedAt !== null && content.expectedAt < content.orderedAt)
    return err(CommonErrors.ValidationFailed({ field: 'expectedAt', reason: 'before the order' }));
  return ok();
}

export function draftPurchaseOrder(input: {
  readonly id: PurchaseOrderId;
  readonly organizationId: OrganizationId;
  readonly content: PurchaseOrderContent;
  readonly now: Date;
}): Result<PurchaseOrderProps, DomainError> {
  const valid = checkContent(input.content);
  if (!valid.ok) return valid;
  return ok({
    id: input.id,
    organizationId: input.organizationId,
    number: null,
    status: 'draft',
    ...input.content,
    sentAt: null,
    closedAt: null,
    cancelledAt: null,
    cancelReason: null,
    version: 1,
    createdAt: input.now,
    updatedAt: input.now,
  });
}

/** Replaces the content of a draft (lines are rebuilt, so ids may change). */
export function revisePurchaseOrder(
  order: PurchaseOrderProps,
  content: PurchaseOrderContent,
  now: Date,
): Result<PurchaseOrderProps, DomainError> {
  if (order.status !== 'draft')
    return err(PurchasingErrors.PurchaseOrderNotEditable({ status: order.status }));
  const valid = checkContent(content);
  if (!valid.ok) return valid;
  return ok({ ...order, ...content, updatedAt: now });
}

export function sendPurchaseOrder(
  order: PurchaseOrderProps,
  now: Date,
): Result<PurchaseOrderProps> {
  const next = purchaseOrderMachine.transition(order.status, 'send');
  return next.ok ? ok({ ...order, status: next.value, sentAt: now, updatedAt: now }) : next;
}

/** Only orders nothing was received against can be cancelled; the others are closed. */
export function cancelPurchaseOrder(
  order: PurchaseOrderProps,
  reason: string,
  now: Date,
): Result<PurchaseOrderProps> {
  const next = purchaseOrderMachine.transition(order.status, 'cancel');
  if (!next.ok) return next;
  return ok({
    ...order,
    status: next.value,
    cancelledAt: now,
    cancelReason: reason.trim() === '' ? null : reason.trim(),
    updatedAt: now,
  });
}

export function closePurchaseOrder(
  order: PurchaseOrderProps,
  now: Date,
): Result<PurchaseOrderProps> {
  const next = purchaseOrderMachine.transition(order.status, 'close');
  return next.ok ? ok({ ...order, status: next.value, closedAt: now, updatedAt: now }) : next;
}

export function openQuantity(line: PurchaseOrderLine): Quantity {
  return line.quantity.subtract(line.receivedQuantity);
}

/** Quantities a receipt puts against the order's lines (several receipt lines may share one). */
export interface ReceivedAgainstLine {
  readonly lineId: PurchaseOrderLineId;
  readonly quantity: Quantity;
}

/**
 * Books a receipt: every line stays within its open quantity (no over-receipt), and the order
 * becomes `received` when nothing is open any more, `partially_received` otherwise.
 */
export function receiveAgainstOrder(
  order: PurchaseOrderProps,
  received: readonly ReceivedAgainstLine[],
  now: Date,
): Result<PurchaseOrderProps, DomainError> {
  if (!purchaseOrderMachine.canTransition(order.status, 'receive_part'))
    return err(PurchasingErrors.PurchaseOrderNotReceivable({ status: order.status }));
  const byLine = new Map<string, Quantity>();
  for (const item of received) {
    const line = order.lines.find((l) => l.id === item.lineId);
    if (line === undefined) return err(PurchasingErrors.LineNotFound({ lineId: item.lineId }));
    if (item.quantity.unit !== line.quantity.unit)
      return err(CommonErrors.ValidationFailed({ field: 'unit', lineId: item.lineId }));
    const sofar = byLine.get(line.id);
    byLine.set(line.id, sofar === undefined ? item.quantity : sofar.add(item.quantity));
  }
  const lines: PurchaseOrderLine[] = [];
  for (const line of order.lines) {
    const extra = byLine.get(line.id);
    if (extra === undefined) {
      lines.push(line);
      continue;
    }
    if (extra.compare(openQuantity(line)) > 0) {
      return err(
        PurchasingErrors.OverReceipt({
          lineId: line.id,
          open: openQuantity(line).toDecimalString(),
          requested: extra.toDecimalString(),
        }),
      );
    }
    lines.push({ ...line, receivedQuantity: line.receivedQuantity.add(extra) });
  }
  const complete = lines.every((l) => openQuantity(l).isZero());
  const next = purchaseOrderMachine.transition(
    order.status,
    complete ? 'receive_all' : 'receive_part',
  );
  return next.ok ? ok({ ...order, lines, status: next.value, updatedAt: now }) : next;
}
