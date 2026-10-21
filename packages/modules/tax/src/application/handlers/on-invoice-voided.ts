import { defineHandler } from '@pravah/events';
import { asId, ok } from '@pravah/kernel';
import { documentRef } from '../../domain/gst-ledger';
import { HANDLER_PREFIX, type HandlerDeps } from './support';

/**
 * A voided invoice leaves the returns but stays in the ledger for audit. When the void arrives before
 * the issue (out-of-order delivery) there is nothing to mark; the row simply never counts because the
 * issue handler replays idempotently and the reversal is re-applied by a later redelivery.
 */
export function createInvoiceVoidedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: `${HANDLER_PREFIX}.invoice-voided`,
    event: 'InvoiceVoided',
    async handle(event, context) {
      const p = event.payload;
      const reversed = await deps.ledger.reverse(
        asId<'OrganizationId'>(p.organizationId),
        documentRef('invoice', p.invoiceId),
        event.id,
      );
      if (!reversed.ok) return reversed;
      if (!reversed.value) {
        context.logger.info('tax: void for an invoice without a ledger row', {
          invoiceId: p.invoiceId,
        });
      }
      return ok();
    },
  });
}
