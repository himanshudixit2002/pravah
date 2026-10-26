import { Money, type OrganizationId } from '@pravah/kernel';
import { type DocumentRef, type GstLedgerEntry } from './gst-ledger';
import { LEDGER_CURRENCY } from './ledger-currency';
import { type TaxPeriod } from './tax-period';

/**
 * A void as the ledger records it. Delivery is at least once and not ordered (ADR-0004): the invoice's
 * handler may still be retrying when its void arrives, so the void must stand on its own instead of
 * being acknowledged and lost.
 */
export interface LedgerReversal {
  /** Id of the event that voided the document. */
  readonly reversedBy: string;
  /** When the document was voided; a placeholder row sits in this instant's period until it arrives. */
  readonly occurredAt: Date;
  readonly period: TaxPeriod;
}

/**
 * The reversed row a void leaves when its document is not in the ledger yet. Reversed rows leave every
 * return, and the document's later upsert replaces every field except the id and the reversal, so the
 * invoice arrives already voided. The SQL function `tax_ledger_reverse` writes the same row.
 */
export function reversalPlaceholder(
  organizationId: OrganizationId,
  ref: DocumentRef,
  reversal: LedgerReversal,
): GstLedgerEntry {
  const zero = Money.zero(LEDGER_CURRENCY);
  return {
    id: reversal.reversedBy,
    organizationId,
    period: reversal.period,
    documentType: ref.documentType,
    documentId: ref.documentId,
    documentNumber: ref.documentId,
    counterpartyId: null,
    counterpartyGstin: null,
    placeOfSupply: null,
    supplyCategory: 'exempt',
    reverseCharge: false,
    isInterState: false,
    taxable: zero,
    cgst: zero,
    sgst: zero,
    igst: zero,
    cess: zero,
    total: zero,
    occurredAt: reversal.occurredAt,
    rateBuckets: [],
    hsnLines: [],
    reversedBy: reversal.reversedBy,
  };
}
