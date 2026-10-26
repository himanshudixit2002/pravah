import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { PurchasingErrors } from './errors';

/**
 * A vendor's payout details as purchasing keeps them: the account number is stored masked (last
 * four digits), like accounting's own bank accounts, so a leaked row or a screen share never
 * exposes it. The full number lives with the bank and the vendor's invoice.
 */
export interface VendorBankDetails {
  readonly accountHolder: string | null;
  readonly bankName: string | null;
  /** `XXXXXXXX1234`. */
  readonly accountNumberMasked: string | null;
  readonly ifsc: string | null;
  readonly upiId: string | null;
}

export interface VendorBankInput {
  readonly accountHolder?: string | null | undefined;
  readonly bankName?: string | null | undefined;
  /** Full digits (masked here) or an already masked value echoed back by an edit form. */
  readonly accountNumber?: string | null | undefined;
  readonly ifsc?: string | null | undefined;
  readonly upiId?: string | null | undefined;
}

export const MASKED_ACCOUNT_PATTERN = /^X{0,16}[0-9]{4}$/;
const ACCOUNT_DIGITS = /^[0-9]{6,20}$/;
const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const UPI_PATTERN = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;

/** `123456789012` → `XXXXXXXX9012`; at most 16 X so the stored value stays short. */
export function maskAccountNumber(digits: string): string {
  const last4 = digits.slice(-4);
  return `${'X'.repeat(Math.min(digits.length - 4, 16))}${last4}`;
}

/** Trimmed text, null when empty, undefined when longer than `max`. */
function text(value: string | null | undefined, max: number): string | null | undefined {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.length > max ? undefined : trimmed;
}

/** Validates and masks; null when nothing was given. */
export function buildBankDetails(
  input: VendorBankInput | null | undefined,
): Result<VendorBankDetails | null, DomainError> {
  if (input === null || input === undefined) return ok(null);
  const invalid = (field: string) => err(PurchasingErrors.InvalidBankDetails({ field }));
  const accountHolder = text(input.accountHolder, 120);
  if (accountHolder === undefined) return invalid('accountHolder');
  const bankName = text(input.bankName, 120);
  if (bankName === undefined) return invalid('bankName');
  const rawAccount = text(input.accountNumber, 40);
  let accountNumberMasked: string | null = null;
  if (rawAccount !== null) {
    const compact = rawAccount === undefined ? '' : rawAccount.replace(/[\s-]/g, '').toUpperCase();
    if (ACCOUNT_DIGITS.test(compact)) accountNumberMasked = maskAccountNumber(compact);
    else if (MASKED_ACCOUNT_PATTERN.test(compact)) accountNumberMasked = compact;
    else return invalid('accountNumber');
  }
  const ifscRaw = text(input.ifsc, 11);
  if (ifscRaw === undefined) return invalid('ifsc');
  const ifsc = ifscRaw === null ? null : ifscRaw.toUpperCase();
  if (ifsc !== null && !IFSC_PATTERN.test(ifsc)) return invalid('ifsc');
  const upiId = text(input.upiId, 320);
  if (upiId === undefined || (upiId !== null && !UPI_PATTERN.test(upiId))) return invalid('upiId');
  const details = { accountHolder, bankName, accountNumberMasked, ifsc, upiId };
  return Object.values(details).every((v) => v === null) ? ok(null) : ok(details);
}
