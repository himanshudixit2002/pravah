import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { TaxErrors } from './errors';

/** GST returns are filed in rupees: the ledger holds rupee documents only (the table checks it too). */
export const LEDGER_CURRENCY = 'INR';

/**
 * Refuses a document in another currency before it reaches the ledger. The events carry no exchange
 * rate, and one foreign-currency row would make every return of its period fail on mixed currencies,
 * so the handler fails visibly instead (the worker retries, then parks the event).
 * TODO(later-multi-currency): convert at the document's rate once sales and purchasing publish it.
 */
export function requireLedgerCurrency(
  currency: string,
  documentId: string,
): Result<void, DomainError> {
  return currency.toUpperCase() === LEDGER_CURRENCY
    ? ok()
    : err(TaxErrors.CurrencyMismatch({ documentId, expected: LEDGER_CURRENCY, got: currency }));
}
