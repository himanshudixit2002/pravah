import { defineHandler } from '@pravah/events';
import { asId, ok } from '@pravah/kernel';
import { documentRef } from '../../domain/gst-ledger';
import { requireLedgerCurrency } from '../../domain/ledger-currency';
import { ledgerEntryFromCreditNoteIssued } from '../../domain/ledger-from-events';
import { HANDLER_PREFIX, type HandlerDeps } from './support';

/** Credit notes reduce output tax; they inherit place of supply and section from the invoice's row. */
export function createCreditNoteIssuedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: `${HANDLER_PREFIX}.credit-note-issued`,
    event: 'CreditNoteIssued',
    async handle(event) {
      const p = event.payload;
      const currency = requireLedgerCurrency(p.total.currency, p.creditNoteId);
      if (!currency.ok) return currency;
      const organizationId = asId<'OrganizationId'>(p.organizationId);
      const original = await deps.ledger.findByDocument(
        organizationId,
        documentRef('invoice', p.invoiceId),
      );
      if (!original.ok) return original;
      const gstin =
        p.customerId === null
          ? ok<string | null>(null)
          : await deps.gstins.customerGstin(organizationId, p.customerId);
      if (!gstin.ok) return gstin;
      const entry = ledgerEntryFromCreditNoteIssued(p, {
        eventId: event.id,
        counterpartyGstin: gstin.value,
        original: original.value,
        timeZone: deps.timeZone,
      });
      const saved = await deps.ledger.upsert(entry);
      return saved.ok ? ok() : saved;
    },
  });
}
