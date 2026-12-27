import { CommonErrors, err, ok, type DomainError, type Money, type Result } from '@pravah/kernel';
import { PaymentErrors } from './errors';

/** NPCI virtual payment address: `handle@psp`. */
export const UPI_VPA_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,255}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;
export const UPI_SCHEME = 'upi://pay';
const MAX_PAYEE_NAME = 99;
const MAX_NOTE = 80;
const MAX_REFERENCE = 35;

export function validateVpa(vpa: string): Result<string, DomainError> {
  const trimmed = vpa.trim();
  return UPI_VPA_PATTERN.test(trimmed)
    ? ok(trimmed.toLowerCase())
    : err(PaymentErrors.UpiVpaInvalid({ vpa: trimmed }));
}

export interface UpiIntentInput {
  readonly vpa: string;
  readonly payeeName: string;
  /** Null leaves the amount to the payer (a static "pay this shop" QR). */
  readonly amount: Money | null;
  readonly note: string | null;
  /** Transaction reference shown in the payer's app and the bank statement (invoice number). */
  readonly reference: string | null;
}

/** RFC 3986 percent-encoding; UPI apps decode `%20`, not `+`. */
function encode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * The UPI deep link (`upi://pay?pa=...&pn=...&am=...&cu=INR&tn=...&tr=...`) that a QR code or an
 * "open in UPI app" button carries. Static intents never go through the gateway: the business sees
 * the money in its bank account, so these are recorded by staff as ordinary payments.
 */
export function buildUpiIntent(input: UpiIntentInput): Result<string, DomainError> {
  const vpa = validateVpa(input.vpa);
  if (!vpa.ok) return vpa;
  const payeeName = input.payeeName.trim().slice(0, MAX_PAYEE_NAME);
  if (payeeName === '') return err(CommonErrors.ValidationFailed({ field: 'payeeName' }));
  const params: [string, string][] = [
    ['pa', vpa.value],
    ['pn', payeeName],
  ];
  if (input.amount !== null) {
    if (input.amount.currency.code !== 'INR') {
      return err(PaymentErrors.CurrencyMismatch({ expected: 'INR' }));
    }
    if (!input.amount.isPositive()) {
      return err(PaymentErrors.InvalidAmount({ amount: input.amount.toJSON() }));
    }
    params.push(['am', input.amount.toMajorString()]);
  }
  params.push(['cu', 'INR']);
  const note = input.note?.trim().slice(0, MAX_NOTE) ?? '';
  if (note !== '') params.push(['tn', note]);
  const reference = input.reference?.trim().slice(0, MAX_REFERENCE) ?? '';
  if (reference !== '') params.push(['tr', reference]);
  return ok(`${UPI_SCHEME}?${params.map(([k, v]) => `${k}=${encode(v)}`).join('&')}`);
}
