import { ok, type AsyncResult } from '@pravah/kernel';
import { type Order } from '../domain/order';
import { type WriteMeta } from '../domain/ports';
import { historyDraft } from '../domain/timeline';
import { type OrdersFulfillmentDeps } from './deps';

type InvoiceDeps = Pick<OrdersFulfillmentDeps, 'orders' | 'invoicing'>;

/**
 * Raises the order's invoice once (sales is idempotent per order) and links it. A delivered order
 * whose stock the delivery issued asks sales not to issue it again; an invoice that took the
 * stock (a paid online order invoiced on confirmation) releases the order's reservation.
 */
export async function ensureInvoice(
  deps: InvoiceDeps,
  order: Order,
  meta: WriteMeta,
): AsyncResult<Order> {
  if (order.props.invoiceId !== null) return ok(order);
  const invoice = await deps.invoicing.invoiceOrder(order, {
    stockAlreadyIssued: order.props.stockIssuedBy === 'order',
  });
  if (!invoice.ok) return invoice;
  const linked = order.linkInvoice(invoice.value.invoiceId, invoice.value.issuedStock);
  if (!linked.ok) return linked;
  return deps.orders.linkInvoice(order, invoice.value.invoiceId, invoice.value.issuedStock, meta);
}

/**
 * The use-case flavour of `ensureInvoice`: the status change already committed, so a sales
 * failure must not fail the request. It leaves an internal timeline note; the follow-up handler
 * on `OrderStatusChanged` retries until the invoice exists.
 */
export async function tryInvoice(deps: InvoiceDeps, order: Order, meta: WriteMeta): Promise<Order> {
  const invoiced = await ensureInvoice(deps, order, meta);
  if (invoiced.ok) return invoiced.value;
  await deps.orders.addHistory(
    order,
    historyDraft('invoice', meta.actor, meta.now, {
      visibility: 'internal',
      note: 'The invoice will be raised shortly',
      meta: { error: invoiced.error.code },
    }),
    meta,
  );
  return order;
}

/** Paid online orders are invoiced on confirmation; everything else on delivery. */
export function invoiceDue(order: Order): boolean {
  const p = order.props;
  if (p.invoiceId !== null) return false;
  if (p.status === 'delivered') return true;
  const confirmedOnline =
    p.paymentMode === 'pay_online' &&
    p.paymentStatus === 'paid' &&
    p.timestamps.confirmedAt !== null;
  return confirmedOnline && p.status !== 'cancelled' && p.status !== 'returned';
}
