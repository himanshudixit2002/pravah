import { type GstLedgerEntry } from './gst-ledger';

/**
 * The order returns list documents in: date, then number, then id as the unique tiebreaker. Adapters
 * sort with it because the Supabase adapter pages by id, not by date.
 */
export function compareLedgerEntries(a: GstLedgerEntry, b: GstLedgerEntry): number {
  return (
    a.occurredAt.getTime() - b.occurredAt.getTime() ||
    a.documentNumber.localeCompare(b.documentNumber) ||
    a.id.localeCompare(b.id)
  );
}
