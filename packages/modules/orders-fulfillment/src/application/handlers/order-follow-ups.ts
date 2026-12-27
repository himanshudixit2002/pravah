import { defineHandler, type EventHandler } from '@pravah/events';
import { ok, type AsyncResult } from '@pravah/kernel';
import { type Order } from '../../domain/order';
import { type WriteMeta } from '../../domain/ports';
import { historyDraft } from '../../domain/timeline';
import { type OrdersFulfillmentDeps } from '../deps';
import { ensureInvoice, invoiceDue } from '../follow-ups';
import { orderOf, orgOf, workerMeta } from './shared';

type Deps = Pick<OrdersFulfillmentDeps, 'orders' | 'invoicing' | 'refunds' | 'clock'>;

/** Gives back what an online payment took, minus what was already refunded. */
async function refundCancelled(deps: Deps, order: Order, meta: WriteMeta): AsyncResult<void> {
  const p = order.props;
  const paid = p.paymentStatus === 'paid' || p.paymentStatus === 'partially_refunded';
  if (!paid || p.paymentId === null) return ok();
  const outstanding = p.totals.total.subtract(p.refunded);
  if (!outstanding.isPositive()) return ok();
  const refunded = await deps.refunds.refund({
    organizationId: p.organizationId,
    orderId: p.id,
    paymentId: p.paymentId,
    amount: outstanding,
    reason: `Order ${p.number} was cancelled`,
    idempotencyKey: `order-cancel:${p.id}`,
  });
  if (!refunded.ok) return refunded;
  const noted = await deps.orders.addHistory(
    order,
    historyDraft('refund', meta.actor, meta.now, {
      note: 'Refund started',
      meta: {
        refundId: refunded.value.refundId,
        amount: outstanding.amount.toString(),
        stage: 'requested',
      },
    }),
    meta,
  );
  return noted.ok ? ok() : noted;
}

async function creditCancelled(deps: Deps, order: Order, meta: WriteMeta): AsyncResult<void> {
  if (order.props.invoiceId === null) return ok();
  const credited = await deps.invoicing.creditCancellation(order);
  if (!credited.ok) return credited;
  const noted = await deps.orders.addHistory(
    order,
    historyDraft('invoice', meta.actor, meta.now, {
      visibility: 'internal',
      note: 'Credit note issued for the cancelled order',
      meta: { creditNoteId: credited.value.creditNoteId },
    }),
    meta,
  );
  return noted.ok ? ok() : noted;
}

/**
 * The retried side of status changes (at-least-once, every step idempotent): a delivered order, or
 * a paid online order once confirmed, gets its invoice; a cancelled order gets its online payment
 * refunded and, when it was invoiced, a credit note. Use cases try the invoice synchronously; this
 * makes sure it happens, including for cancellations made by the customer.
 */
export function orderFollowUpsHandler(deps: Deps): EventHandler<'OrderStatusChanged'> {
  return defineHandler({
    name: 'orders.followUpStatusChange',
    event: 'OrderStatusChanged',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      if (!['confirmed', 'delivered', 'cancelled'].includes(p.toStatus)) return ok();
      const found = await deps.orders.findById(orgOf(p.organizationId), orderOf(p.orderId));
      if (!found.ok) return found;
      if (found.value === null) return ok();
      const order = found.value;
      const meta = workerMeta(deps, event);
      if (p.toStatus === 'cancelled') {
        const credited = await creditCancelled(deps, order, meta);
        if (!credited.ok) return credited;
        return refundCancelled(deps, order, meta);
      }
      if (!invoiceDue(order)) return ok();
      const invoiced = await ensureInvoice(deps, order, meta);
      return invoiced.ok ? ok() : invoiced;
    },
  });
}
