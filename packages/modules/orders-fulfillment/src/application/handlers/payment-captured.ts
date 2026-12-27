import { defineHandler, type EventHandler } from '@pravah/events';
import { Money, asId, ok, type AsyncResult, type DomainError } from '@pravah/kernel';
import { type CapturedPayment, type Order } from '../../domain/order';
import { type WriteMeta } from '../../domain/ports';
import { SYSTEM_ACTOR, historyDraft } from '../../domain/timeline';
import { type OrdersFulfillmentDeps } from '../deps';
import { ensureInvoice, invoiceDue } from '../follow-ups';
import { orderOf, orgOf, workerMeta } from './shared';

type Deps = Pick<OrdersFulfillmentDeps, 'orders' | 'invoicing' | 'refunds' | 'clock'>;

/** Refusals the business can fix (no stock to reserve...) are not worth retrying the event for. */
const RETRYABLE = new Set(['CONFLICT', 'UNEXPECTED', 'ROW_SHAPE_INVALID']);

function isRetryable(error: DomainError): boolean {
  return RETRYABLE.has(error.code);
}

async function note(
  deps: Deps,
  order: Order,
  meta: WriteMeta,
  text: string,
  extra: Record<string, string>,
) {
  return deps.orders.addHistory(
    order,
    historyDraft('payment', meta.actor, meta.now, {
      visibility: 'internal',
      note: text,
      meta: extra,
    }),
    meta,
  );
}

/** Marks the order paid and, when it is still placed, confirms it in the same unit of work. */
async function recordCapture(
  deps: Deps,
  order: Order,
  payment: CapturedPayment,
  meta: WriteMeta,
): AsyncResult<Order> {
  if (order.props.status === 'placed') {
    const version = order.props.version;
    const change = order.confirmWithPayment(payment, SYSTEM_ACTOR);
    if (change.ok) {
      const saved = await deps.orders.saveTransition(order, change.value, version, meta);
      if (saved.ok || isRetryable(saved.error)) return saved;
      // Paid but not confirmable now (stock): keep the money on the order, let the business decide.
      const fresh = await deps.orders.findById(order.props.organizationId, order.id);
      if (!fresh.ok || fresh.value === null) return saved;
      order = fresh.value;
      await note(deps, order, meta, 'Paid online; confirm the order when it can be fulfilled', {
        error: saved.error.code,
      });
    }
  }
  const recorded = order.recordPayment(payment);
  if (!recorded.ok) return recorded;
  return deps.orders.recordPayment(order, payment, meta);
}

/**
 * `PaymentCaptured` for a storefront order (business collection): the online payment confirms the
 * order (reserving stock) and the order is invoiced. A payment for another amount only leaves a
 * note; a payment that arrives after the order was cancelled is refunded.
 */
export function paymentCapturedHandler(deps: Deps): EventHandler<'PaymentCaptured'> {
  return defineHandler({
    name: 'orders.onPaymentCaptured',
    event: 'PaymentCaptured',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      if (p.flow !== 'business_collection' || p.referenceType !== 'order') return ok();
      const meta = workerMeta(deps, event);
      const found = await deps.orders.findById(orgOf(p.organizationId), orderOf(p.referenceId));
      if (!found.ok) return found;
      if (found.value === null) return ok();
      let order = found.value;
      const payment: CapturedPayment = {
        paymentId: asId<'PaymentId'>(p.paymentId),
        amount: Money.fromJSON(p.amount),
        capturedAt: new Date(p.capturedAt),
      };
      const known = order.props.paymentId === payment.paymentId;
      if (!known && order.props.paymentId !== null) {
        const noted = await note(
          deps,
          order,
          meta,
          'A second online payment arrived for this order',
          {
            paymentId: payment.paymentId,
          },
        );
        return noted.ok ? ok() : noted;
      }
      const sameCurrency = payment.amount.currency.equals(order.props.totals.total.currency);
      if (!known && (!sameCurrency || !payment.amount.equals(order.props.totals.total))) {
        const noted = await note(
          deps,
          order,
          meta,
          'The online payment does not match the order total',
          {
            paymentId: payment.paymentId,
            amount: payment.amount.amount.toString(),
          },
        );
        return noted.ok ? ok() : noted;
      }
      if (!known) {
        const recorded = await recordCapture(deps, order, payment, meta);
        if (!recorded.ok) return recorded;
        order = recorded.value;
      }
      if (order.props.status === 'cancelled') {
        const refunded = await deps.refunds.refund({
          organizationId: order.props.organizationId,
          orderId: order.id,
          paymentId: payment.paymentId,
          amount: payment.amount,
          reason: `Order ${order.props.number} was cancelled before the payment arrived`,
          idempotencyKey: `order-late-payment:${payment.paymentId}`,
        });
        return refunded.ok ? ok() : refunded;
      }
      if (!invoiceDue(order)) return ok();
      const invoiced = await ensureInvoice(deps, order, meta);
      return invoiced.ok ? ok() : invoiced;
    },
  });
}
