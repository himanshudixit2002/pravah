import { type Money } from '@pravah/kernel';
import { isIsoDate } from '../scan/scan-payload';

/**
 * The "no QR code" claim route (SPEC: business + invoice number + amount + date), validated on the
 * device before the server matches it against the business's invoices.
 */
export interface BillClaimDraft {
  readonly organizationId: string | null;
  readonly invoiceNumber: string;
  readonly amount: Money | null;
  /** As typed: DD/MM/YYYY (Indian order). */
  readonly date: string;
}

export type BillClaimField = 'business' | 'invoiceNumber' | 'amount' | 'date';
export type BillClaimProblem = 'required' | 'invalid' | 'future' | 'tooOld';

export type BillClaimErrors = Partial<Record<BillClaimField, BillClaimProblem>>;

/** Claims older than this are refused on the device; businesses rarely honour older bills. */
export const MAX_CLAIM_AGE_DAYS = 365;
const INVOICE_NUMBER = /^[A-Za-z0-9][A-Za-z0-9/_\-. ]{0,39}$/;

/** "20/10/2026", "20-10-2026" or "20.10.2026" → "2026-10-20"; null when it is not a real date. */
export function parseIndianDate(text: string): string | null {
  const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text.trim());
  if (match === null) return null;
  const [, day = '', month = '', year = ''] = match;
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  return isIsoDate(iso) ? iso : null;
}

/** "2026-10-20" → "20/10/2026", for prefilling the field. */
export function formatIndianDate(iso: string): string {
  const [year = '', month = '', day = ''] = iso.split('-');
  return `${day}/${month}/${year}`;
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round(
    (Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000,
  );
}

export interface ValidBillClaim {
  readonly organizationId: string;
  readonly invoiceNumber: string;
  readonly amount: Money;
  readonly invoiceDate: string;
}

/** Field problems, or the cleaned claim when there are none. `todayIso` is the device's date. */
export function validateBillClaim(
  draft: BillClaimDraft,
  todayIso: string,
): { readonly ok: true; readonly value: ValidBillClaim } | { readonly ok: false; readonly errors: BillClaimErrors } {
  const errors: BillClaimErrors = {};
  const invoiceNumber = draft.invoiceNumber.trim().replace(/\s+/g, ' ');
  if (draft.organizationId === null) errors.business = 'required';
  if (invoiceNumber === '') errors.invoiceNumber = 'required';
  else if (!INVOICE_NUMBER.test(invoiceNumber)) errors.invoiceNumber = 'invalid';
  if (draft.amount === null) errors.amount = 'required';
  else if (!draft.amount.isPositive()) errors.amount = 'invalid';
  const date = draft.date.trim() === '' ? null : parseIndianDate(draft.date);
  if (draft.date.trim() === '') errors.date = 'required';
  else if (date === null) errors.date = 'invalid';
  else if (daysBetween(todayIso, date) > 0) errors.date = 'future';
  else if (daysBetween(date, todayIso) > MAX_CLAIM_AGE_DAYS) errors.date = 'tooOld';

  if (
    Object.keys(errors).length > 0 ||
    draft.organizationId === null ||
    draft.amount === null ||
    date === null
  ) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: { organizationId: draft.organizationId, invoiceNumber, amount: draft.amount, invoiceDate: date },
  };
}

/** The device's local calendar date as `YYYY-MM-DD`. */
export function localIsoDate(epochMs: number): string {
  const date = new Date(epochMs);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
