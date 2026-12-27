import { type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type CampaignId, type InvoiceId, type LedgerEntryId } from '../ids';

/** Every movement of points is one immutable row; `transfer` moves points between merged customers. */
export const LEDGER_KINDS = ['earn', 'redeem', 'expire', 'adjust', 'reverse', 'transfer'] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

/** Where points came from or went to (ledger `source_type`). */
export const LEDGER_SOURCES = {
  invoice: 'invoice',
  invoiceMultiplier: 'invoice_multiplier',
  reward: 'reward',
  redemption: 'redemption',
  lot: 'points_lot',
  merge: 'customer_merge',
  manual: 'manual',
} as const;

export interface PointsLedgerEntry {
  readonly id: LedgerEntryId;
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  /** Positive credits, negative debits; never zero. */
  readonly delta: number;
  /** The account balance after this entry: the running-balance invariant. */
  readonly balanceAfter: number;
  readonly kind: LedgerKind;
  readonly sourceType: string;
  readonly sourceId: string | null;
  readonly sourceInvoiceId: InvoiceId | null;
  /** The rewards campaign behind a reward credit, so a `RewardRevoked` can find it. */
  readonly campaignId: CampaignId | null;
  /** The lot a targeted debit (expiry, reversal) took points from first. */
  readonly lotId: LedgerEntryId | null;
  /** When the points of a credit expire. */
  readonly expiresAt: Date | null;
  readonly details: Readonly<Record<string, unknown>>;
  readonly at: Date;
}

/** Credits an `InvoiceVoided` reverses under the loyalty void policy (campaign rewards are not). */
export const BASE_EARN_SOURCES: readonly string[] = [
  LEDGER_SOURCES.invoice,
  LEDGER_SOURCES.invoiceMultiplier,
];

/** `true` when every entry's `balanceAfter` equals the running sum of the deltas before it. */
export function hasConsistentRunningBalance(
  entries: readonly PointsLedgerEntry[],
  openingBalance = 0,
): boolean {
  let balance = openingBalance;
  for (const e of entries) {
    if (e.delta === 0) return false;
    balance += e.delta;
    if (e.balanceAfter !== balance) return false;
  }
  return true;
}
