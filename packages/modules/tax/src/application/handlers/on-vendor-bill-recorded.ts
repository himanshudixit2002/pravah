import { defineHandler } from '@pravah/events';
import { asId, ok } from '@pravah/kernel';
import { requireLedgerCurrency } from '../../domain/ledger-currency';
import { ledgerEntryFromVendorBillRecorded } from '../../domain/ledger-from-events';
import { HANDLER_PREFIX, type HandlerDeps } from './support';

/** Vendor bills are the input-tax side: ITC, or reverse-charge liability plus ITC. */
export function createVendorBillRecordedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: `${HANDLER_PREFIX}.vendor-bill-recorded`,
    event: 'VendorBillRecorded',
    async handle(event) {
      const p = event.payload;
      const currency = requireLedgerCurrency(p.total.currency, p.billId);
      if (!currency.ok) return currency;
      const organizationId = asId<'OrganizationId'>(p.organizationId);
      const gstin = await deps.gstins.vendorGstin(organizationId, p.vendorId);
      if (!gstin.ok) return gstin;
      const entry = ledgerEntryFromVendorBillRecorded(p, {
        eventId: event.id,
        counterpartyGstin: gstin.value,
        timeZone: deps.timeZone,
      });
      const saved = await deps.ledger.upsert(entry);
      return saved.ok ? ok() : saved;
    },
  });
}
