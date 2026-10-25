import { defineHandler } from '@pravah/events';
import { asId, ok } from '@pravah/kernel';
import { documentRef } from '../../domain/gst-ledger';
import { TaxPeriod } from '../../domain/tax-period';
import { HANDLER_PREFIX, LEDGER_CURRENCY, type HandlerDeps } from './support';

/**
 * A voided invoice leaves the returns but stays in the ledger for audit. Delivery is not ordered: when
 * the void arrives before the issue (the issue handler may still be retrying), the repository parks a
 * reversed placeholder and the issue, when it lands, keeps that reversal. Acknowledging the void
 * without recording it would let the invoice into the return.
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
        {
          reversedBy: event.id,
          occurredAt: new Date(p.voidedAt),
          period: TaxPeriod.fromIso(p.voidedAt, deps.timeZone),
          // A placeholder carries no amounts; the invoice's own upsert sets the real currency.
          currency: LEDGER_CURRENCY,
        },
      );
      if (!reversed.ok) return reversed;
      if (!reversed.value) {
        context.logger.info('tax: invoice already voided or recorded for another organization', {
          invoiceId: p.invoiceId,
        });
      }
      return ok();
    },
  });
}
