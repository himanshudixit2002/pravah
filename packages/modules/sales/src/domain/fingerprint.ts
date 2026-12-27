import { type Money } from '@pravah/kernel';
import { isIsoDate, type IsoDate } from './dates';
import { sha256Hex } from './sha256';

/** What identifies a sale for duplicate-claim detection, whichever route the claim takes. */
export interface FingerprintParts {
  readonly organizationId: string;
  readonly invoiceNumber: string;
  /** The grand total payable, in minor units. */
  readonly grandTotal: Money | bigint;
  /** Issue date in the business time zone (`YYYY-MM-DD`). */
  readonly issueDate: IsoDate;
}

/**
 * `INV/2026-27/0042`, `inv-2026-27-0042` and ` INV 2026 27 0042 ` are the same invoice: keep ASCII
 * letters and digits only, then upper-case. Stripping first and upper-casing second keeps
 * TypeScript and Postgres in step (`upper(regexp_replace(n, '[^A-Za-z0-9]', '', 'g'))`) even for
 * characters whose upper case differs between engines.
 */
export function normaliseInvoiceNumber(number: string): string {
  return number.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

/** The canonical text that is hashed: `orgId|NUMBER|grandTotalMinor|YYYY-MM-DD`. */
export function fingerprintInput(parts: FingerprintParts): string {
  if (!isIsoDate(parts.issueDate)) throw new RangeError(`issueDate must be YYYY-MM-DD`);
  const total = typeof parts.grandTotal === 'bigint' ? parts.grandTotal : parts.grandTotal.amount;
  return [
    parts.organizationId.toLowerCase(),
    normaliseInvoiceNumber(parts.invoiceNumber),
    total.toString(),
    parts.issueDate,
  ].join('|');
}

/**
 * The invoice fingerprint: sha256 hex of (organization id, normalised number, grand total, date).
 * Rewards imports this to detect a sale claimed twice (QR, typed number or external upload), and
 * `sales_issue_invoice` stores the same value computed in SQL.
 */
export const InvoiceFingerprint = {
  compute(parts: FingerprintParts): string {
    return sha256Hex(fingerprintInput(parts));
  },
  matches(fingerprint: string, parts: FingerprintParts): boolean {
    return fingerprint === InvoiceFingerprint.compute(parts);
  },
} as const;
