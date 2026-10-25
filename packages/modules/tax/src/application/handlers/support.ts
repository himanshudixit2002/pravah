import { err, ok, type DomainError, type Logger, type Result } from '@pravah/kernel';
import { TaxErrors } from '../../domain/errors';
import { type CounterpartyGstinLookup, type GstLedgerRepository } from '../../domain/ports';

/** What the ledger handlers need. They run worker-side with the service role; no actor checks. */
export interface HandlerDeps {
  readonly ledger: GstLedgerRepository;
  readonly gstins: CounterpartyGstinLookup;
  /** Business time zone for period assignment; defaults to IST. */
  readonly timeZone?: string | undefined;
  readonly logger?: Logger | undefined;
}

export const HANDLER_PREFIX = 'tax';

/** GST returns are filed in rupees; the ledger holds rupee documents only. */
export const LEDGER_CURRENCY = 'INR';

/**
 * Refuses a document in another currency. The events carry no exchange rate, and one foreign-currency
 * row would make every return of its period fail on mixed currencies, so the handler fails visibly (the
 * worker retries and parks the event) instead. TODO(later-multi-currency): convert at the document's
 * rate once sales and purchasing publish it.
 */
export function requireLedgerCurrency(
  currency: string,
  documentId: string,
): Result<void, DomainError> {
  return currency.toUpperCase() === LEDGER_CURRENCY
    ? ok()
    : err(TaxErrors.CurrencyMismatch({ documentId, expected: LEDGER_CURRENCY, got: currency }));
}
