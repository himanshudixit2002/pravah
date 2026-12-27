import { err, ok, type DomainError, type Money, type Result } from '@pravah/kernel';
import { SalesErrors } from './errors';
import { normaliseInvoiceNumber } from './fingerprint';

export interface UpiIntentInput {
  /** The payee's virtual payment address, e.g. `chaipoint@okaxis`. */
  readonly payeeVpa: string;
  readonly payeeName: string;
  readonly amount: Money;
  /** Shown to the payer: "Invoice INV/2026-27/0042". */
  readonly note: string;
  /** Transaction reference echoed back by the payer's app; the invoice number. */
  readonly reference: string;
  /** Merchant category code, when the payee is a registered merchant. */
  readonly merchantCode?: string | undefined;
}

const VPA = /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$/;
const MAX_NAME = 99;
const MAX_NOTE = 80;
const MAX_REFERENCE = 35;

function invalid(field: string, reason: string) {
  return err(SalesErrors.UpiInvalid({ field, reason }));
}

/**
 * Builds the `upi://pay?...` deep link that every UPI app understands (NPCI linking
 * specification). UPI settles rupees only, so another currency is refused; the amount is fixed so
 * the payer cannot change it.
 */
export function buildUpiIntent(input: UpiIntentInput): Result<string, DomainError> {
  const vpa = input.payeeVpa.trim();
  if (!VPA.test(vpa)) return invalid('payeeVpa', 'not a valid UPI id');
  const name = input.payeeName.trim();
  if (name.length === 0 || name.length > MAX_NAME) return invalid('payeeName', 'required');
  if (input.amount.currency.code !== 'INR') return invalid('amount', 'UPI accepts INR only');
  if (!input.amount.isPositive()) return invalid('amount', 'must be greater than zero');
  const reference = normaliseInvoiceNumber(input.reference).slice(0, MAX_REFERENCE);
  if (reference.length === 0) return invalid('reference', 'required');
  if (input.merchantCode !== undefined && !/^\d{4}$/.test(input.merchantCode)) {
    return invalid('merchantCode', 'must be four digits');
  }
  const params: [string, string][] = [
    ['pa', vpa],
    ['pn', name],
    ['am', input.amount.toMajorString()],
    ['cu', 'INR'],
    ['tn', input.note.trim().slice(0, MAX_NOTE)],
    ['tr', reference],
  ];
  if (input.merchantCode !== undefined) params.push(['mc', input.merchantCode]);
  const query = params
    .filter(([, v]) => v.length > 0)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  return ok(`upi://pay?${query}`);
}
