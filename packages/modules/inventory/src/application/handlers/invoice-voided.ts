import { defineHandler, type EventHandler } from '@pravah/events';
import { ok, type AsyncResult } from '@pravah/kernel';
import { type InventoryDeps } from '../deps';
import { metaFromEvent } from '../meta';
import { returnStock } from '../stock-service';
import { orgOf } from './shared';

type Deps = Pick<InventoryDeps, 'stock' | 'publisher' | 'ids' | 'clock'>;

/**
 * A voided invoice brings back everything it issued and that no credit note returned yet, each
 * unit to the branch it left from, at its original cost. Invoices that moved no stock are a no-op.
 */
export function invoiceVoidedHandler(deps: Deps): EventHandler<'InvoiceVoided'> {
  return defineHandler({
    name: 'inventory.onInvoiceVoided',
    event: 'InvoiceVoided',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      const outcome = await returnStock(
        deps,
        {
          organizationId: orgOf(p.organizationId),
          locationId: null,
          reference: { type: 'invoice_void', id: p.invoiceId },
          original: { type: 'invoice', id: p.invoiceId },
          lines: null,
        },
        metaFromEvent(event, deps.clock),
      );
      return outcome.ok ? ok() : outcome;
    },
  });
}
