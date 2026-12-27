import { type StatusChange } from './order';
import { historyDraft, type HistoryDraft } from './timeline';

/**
 * The timeline row of a status change (`orders_transition` writes the same keys). Status rows are
 * customer-visible, so they carry tracking but never a team member's id.
 */
export function historyForChange(change: StatusChange): HistoryDraft {
  const meta: Record<string, string | boolean> = {};
  if (change.courier !== null) {
    meta.courierName = change.courier.courierName;
    meta.trackingNumber = change.courier.trackingNumber;
    if (change.courier.trackingUrl !== null) meta.trackingUrl = change.courier.trackingUrl;
  }
  if (change.assigneeUserId !== null) meta.assigned = true;
  if (change.paymentCollected) meta.paymentCollected = true;
  if (change.payment !== null) meta.paymentId = change.payment.paymentId;
  return historyDraft('status', change.actor, change.at, {
    fromStatus: change.from,
    toStatus: change.to,
    note: change.note,
    meta,
  });
}
