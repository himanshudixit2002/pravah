import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok, type AsyncResult } from '@pravah/kernel';
import { type OrdersFulfillmentDeps } from '../deps';
import { orgOf, workerMeta } from './shared';

/**
 * `InvoiceIssued` for an invoice sales raised from an order (its own handler, or `invoiceOrder`):
 * links the invoice id. An invoice issued before the delivery took the stock out, so the order's
 * reservation is released (`linkInvoice`). Invoices of other sources are ignored.
 */
export function invoiceIssuedHandler(
  deps: Pick<OrdersFulfillmentDeps, 'orders' | 'invoiceSources' | 'clock'>,
): EventHandler<'InvoiceIssued'> {
  return defineHandler({
    name: 'orders.onInvoiceIssued',
    event: 'InvoiceIssued',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      const organizationId = orgOf(p.organizationId);
      const invoiceId = asId<'InvoiceId'>(p.invoiceId);
      const orderId = await deps.invoiceSources.orderOf(organizationId, invoiceId);
      if (!orderId.ok) return orderId;
      if (orderId.value === null) return ok();
      const found = await deps.orders.findById(organizationId, orderId.value);
      if (!found.ok) return found;
      const order = found.value;
      if (order?.props.invoiceId !== null) return ok();
      const issuedStock = order.props.stockIssuedBy === null;
      const linked = order.linkInvoice(invoiceId, issuedStock);
      if (!linked.ok) return linked;
      const saved = await deps.orders.linkInvoice(
        order,
        invoiceId,
        issuedStock,
        workerMeta(deps, event),
      );
      return saved.ok ? ok() : saved;
    },
  });
}
