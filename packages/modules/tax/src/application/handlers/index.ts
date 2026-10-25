import { type AnyEventHandler } from '@pravah/events';
import { createCreditNoteIssuedHandler } from './on-credit-note-issued';
import { createInvoiceIssuedHandler } from './on-invoice-issued';
import { createInvoiceVoidedHandler } from './on-invoice-voided';
import { createVendorBillRecordedHandler } from './on-vendor-bill-recorded';
import { type HandlerDeps } from './support';

/** Every handler this module registers with the event worker. */
export function createTaxHandlers(deps: HandlerDeps): readonly AnyEventHandler[] {
  return [
    createInvoiceIssuedHandler(deps),
    createInvoiceVoidedHandler(deps),
    createCreditNoteIssuedHandler(deps),
    createVendorBillRecordedHandler(deps),
  ];
}

export { createCreditNoteIssuedHandler } from './on-credit-note-issued';
export { createInvoiceIssuedHandler } from './on-invoice-issued';
export { createInvoiceVoidedHandler } from './on-invoice-voided';
export { createVendorBillRecordedHandler } from './on-vendor-bill-recorded';
export {
  HANDLER_PREFIX,
  LEDGER_CURRENCY,
  requireLedgerCurrency,
  type HandlerDeps,
} from './support';
