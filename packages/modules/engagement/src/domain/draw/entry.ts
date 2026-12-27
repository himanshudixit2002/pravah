import { type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type CampaignId, type DrawEntryId, type DrawId, type InvoiceId } from '../ids';
import { MAX_ENTRY_WEIGHT, participantKey, type DrawTicketEntry } from './fairness';

/** `reward`: granted by a rewards campaign rule. `free_entry`: the no-purchase-necessary form. */
export const ENTRY_SOURCES = ['reward', 'free_entry'] as const;
export type EntrySource = (typeof ENTRY_SOURCES)[number];

export const ENTRY_STATUSES = ['eligible', 'ineligible'] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

/**
 * Why an entry stopped counting. Grants naming a closed or cancelled draw are not ineligible: they go
 * back to the campaign pool and join its next draw (ADR-0111).
 */
export const INELIGIBLE_REASONS = ['invoice_voided'] as const;
export type IneligibleReason = (typeof INELIGIBLE_REASONS)[number];

/**
 * A chance in a campaign's draws. Entries belong to the campaign; `drawId` is set when a grant names a
 * draw or when the next draw of the campaign commits and takes every eligible entry still unassigned
 * (ADR-0111). `weight` tickets per entry, so "5 entries" from one invoice is one row of weight 5.
 */
export interface DrawEntryProps {
  readonly id: DrawEntryId;
  readonly organizationId: OrganizationId;
  readonly campaignId: CampaignId;
  readonly drawId: DrawId | null;
  readonly customerId: CustomerId;
  readonly source: EntrySource;
  /** Idempotency key of the source: the `RewardGranted` event id or the free entry id. */
  readonly sourceRef: string;
  readonly sourceInvoiceId: InvoiceId | null;
  readonly weight: number;
  readonly status: EntryStatus;
  readonly ineligibleReason: IneligibleReason | null;
  readonly createdAt: Date;
}

export function clampWeight(requested: number): number {
  return Math.min(Math.max(Math.trunc(requested), 1), MAX_ENTRY_WEIGHT);
}

/** The entry as it takes part in a draw: participant pseudonym instead of the customer id. */
export function toTicket(entry: DrawEntryProps, drawId: DrawId): DrawTicketEntry {
  return {
    entryId: entry.id.toLowerCase(),
    participantKey: participantKey(drawId, entry.customerId),
    weight: entry.weight,
  };
}

export function markIneligible(entry: DrawEntryProps, reason: IneligibleReason): DrawEntryProps {
  return entry.status === 'ineligible'
    ? entry
    : { ...entry, status: 'ineligible', ineligibleReason: reason };
}
