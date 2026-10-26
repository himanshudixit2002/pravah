import { defineHandler, type EventHandler } from '@pravah/events';
import { ok, type AsyncResult } from '@pravah/kernel';
import { type InventoryDeps } from '../deps';
import { metaFromEvent } from '../meta';
import { returnStock } from '../stock-service';
import { orgOf } from './shared';

type Deps = Pick<InventoryDeps, 'stock' | 'publisher' | 'ids' | 'clock' | 'creditNoteReturns'>;

/**
 * Returns the goods a credit note sends back to stock, at the cost the invoice issued them at.
 * The event carries no lines, so they come from `CreditNoteReturnSource`; a credit note with no
 * returned goods (a price correction) moves nothing. When sales already called `inventory_return`
 * inside its credit-note function, the return replays without effect.
 */
export function creditNoteIssuedHandler(deps: Deps): EventHandler<'CreditNoteIssued'> {
  return defineHandler({
    name: 'inventory.onCreditNoteIssued',
    event: 'CreditNoteIssued',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      const organizationId = orgOf(p.organizationId);
      const returned = await deps.creditNoteReturns.returnedLines(organizationId, p.creditNoteId);
      if (!returned.ok) return returned;
      if (returned.value.length === 0) return ok();
      const outcome = await returnStock(
        deps,
        {
          organizationId,
          locationId: null,
          reference: { type: 'credit_note', id: p.creditNoteId },
          original: { type: 'invoice', id: p.invoiceId },
          lines: returned.value.map((line) => ({
            variantId: line.variantId,
            productId: line.variantId === null ? line.productId : null,
            quantity: line.quantity,
            serialNumbers: [],
          })),
        },
        metaFromEvent(event, deps.clock),
      );
      return outcome.ok ? ok() : outcome;
    },
  });
}
