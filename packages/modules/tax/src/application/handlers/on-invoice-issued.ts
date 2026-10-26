import { defineHandler } from '@pravah/events';
import { asId, ok } from '@pravah/kernel';
import { requireLedgerCurrency } from '../../domain/ledger-currency';
import { ledgerEntryFromInvoiceIssued } from '../../domain/ledger-from-events';
import { HANDLER_PREFIX, type HandlerDeps } from './support';

/** Every issued invoice becomes one output-tax row in the GST ledger for its period. */
export function createInvoiceIssuedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: `${HANDLER_PREFIX}.invoice-issued`,
    event: 'InvoiceIssued',
    async handle(event) {
      const p = event.payload;
      const currency = requireLedgerCurrency(p.currency, p.invoiceId);
      if (!currency.ok) return currency;
      const organizationId = asId<'OrganizationId'>(p.organizationId);
      const gstin =
        p.customerId === null
          ? ok<string | null>(null)
          : await deps.gstins.customerGstin(organizationId, p.customerId);
      if (!gstin.ok) return gstin;
      const entry = ledgerEntryFromInvoiceIssued(p, {
        eventId: event.id,
        counterpartyGstin: gstin.value,
        timeZone: deps.timeZone,
      });
      const saved = await deps.ledger.upsert(entry);
      return saved.ok ? ok() : saved;
    },
  });
}
