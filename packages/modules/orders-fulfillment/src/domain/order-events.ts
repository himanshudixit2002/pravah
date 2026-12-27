import { type ProofOfDelivery } from './fulfilment';
import { pendingEvent, type PendingEvent } from './pending-event';
import { type OrderProps } from './order';
import { type OrderStatus } from './types';

/**
 * Event payloads built from the order's state, in one place. `orders_place`, `orders_transition`
 * and `orders_capture_proof` build the same shapes in SQL (`app.orders_status_event`), so the
 * catalog schema is met by both adapters.
 */
export function orderPlacedEvent(state: OrderProps): PendingEvent<'OrderPlaced'> {
  return pendingEvent('OrderPlaced', {
    organizationId: state.organizationId,
    orderId: state.id,
    orderNumber: state.number,
    customerId: state.customerId,
    branchId: state.branchId,
    fulfilmentMethod: state.fulfilment.method,
    paymentMode: state.paymentMode,
    total: state.totals.total.toJSON(),
    lines: state.lines.map((line) => ({
      productId: line.snapshot.productId,
      variantId: line.snapshot.variantId,
      quantity: line.quantity.toJSON(),
      unitPrice: line.unitPrice.toJSON(),
    })),
    placedAt: state.timestamps.placedAt.toISOString(),
  });
}

export function statusChangedEvent(
  state: OrderProps,
  from: OrderStatus | null,
  at: Date,
  note: string | null,
): PendingEvent<'OrderStatusChanged'> {
  return pendingEvent('OrderStatusChanged', {
    organizationId: state.organizationId,
    orderId: state.id,
    customerId: state.customerId,
    fromStatus: from,
    toStatus: state.status,
    at: at.toISOString(),
    note,
    trackingNumber: state.fulfilment.trackingNumber,
    trackingUrl: state.fulfilment.trackingUrl,
    invoiceId: state.invoiceId,
  });
}

export function proofCapturedEvent(
  state: OrderProps,
  proof: ProofOfDelivery,
): PendingEvent<'DeliveryProofCaptured'> {
  return pendingEvent('DeliveryProofCaptured', {
    organizationId: state.organizationId,
    orderId: state.id,
    method: proof.type,
    fileId: proof.fileId,
    at: proof.capturedAt.toISOString(),
  });
}
