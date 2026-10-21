import { type EventPayload } from '@pravah/events';
import { Money, Quantity, asId, isUnitCode, type UnitCode } from '@pravah/kernel';
import {
  classifySupply,
  isInterStateBreakup,
  rateBucketsFromBreakup,
  rateBucketsFromLines,
  sumBuckets,
  zeroRatedAsTaxable,
  type GstLedgerEntry,
} from './gst-ledger';
import { FOREIGN_COUNTRY_CODE } from './state-codes';
import { TaxPeriod } from './tax-period';

/**
 * Turns the sales and purchasing event payloads into ledger rows. Everything the events do not carry
 * (counterparty GSTIN, the invoice's place of supply for a credit note) arrives through the context.
 */
function quantityFromJson(json: { scaled: string; unit: string } | null): Quantity | null {
  if (json === null) return null;
  const unit: UnitCode = isUnitCode(json.unit) ? json.unit : 'unit';
  return Quantity.fromScaled(json.scaled, unit);
}

export interface EventContext {
  readonly eventId: string;
  readonly counterpartyGstin: string | null;
  readonly timeZone?: string | undefined;
}

export function ledgerEntryFromInvoiceIssued(
  p: EventPayload<'InvoiceIssued'>,
  ctx: EventContext,
): GstLedgerEntry {
  const currency = p.currency;
  const isInterState = isInterStateBreakup(p.taxBreakup);
  const raw =
    p.taxBreakup.length > 0
      ? rateBucketsFromBreakup(p.taxBreakup, currency)
      : rateBucketsFromLines(p.lines, isInterState, currency);
  const buckets = p.placeOfSupplyStateCode === FOREIGN_COUNTRY_CODE ? zeroRatedAsTaxable(raw) : raw;
  const sums = sumBuckets(buckets, currency);
  const total = Money.fromJSON(p.grandTotal);
  return {
    id: ctx.eventId,
    organizationId: asId<'OrganizationId'>(p.organizationId),
    period: TaxPeriod.fromIso(p.issuedAt, ctx.timeZone),
    documentType: 'invoice',
    documentId: p.invoiceId,
    documentNumber: p.invoiceNumber,
    counterpartyId: p.customerId,
    counterpartyGstin: ctx.counterpartyGstin,
    placeOfSupply: p.placeOfSupplyStateCode,
    supplyCategory: classifySupply({
      placeOfSupply: p.placeOfSupplyStateCode,
      counterpartyGstin: ctx.counterpartyGstin,
      isInterState,
      total,
      buckets,
    }),
    reverseCharge: p.reverseCharge,
    isInterState,
    ...sums,
    total,
    occurredAt: new Date(p.issuedAt),
    rateBuckets: buckets,
    hsnLines: p.lines.map((line) => ({
      hsnSac: line.hsnSac,
      description: line.description,
      quantity: quantityFromJson(line.quantity),
      taxable: Money.fromJSON(line.taxableAmount),
      tax: Money.fromJSON(line.taxAmount),
    })),
    reversedBy: null,
  };
}

export interface CreditNoteContext extends EventContext {
  /** The invoice's ledger row, when it was ingested; the note inherits its place of supply and section. */
  readonly original: GstLedgerEntry | null;
}

export function ledgerEntryFromCreditNoteIssued(
  p: EventPayload<'CreditNoteIssued'>,
  ctx: CreditNoteContext,
): GstLedgerEntry {
  const currency = p.total.currency;
  const isInterState = isInterStateBreakup(p.taxBreakup);
  const raw = rateBucketsFromBreakup(p.taxBreakup, currency);
  const buckets =
    ctx.original?.placeOfSupply === FOREIGN_COUNTRY_CODE ? zeroRatedAsTaxable(raw) : raw;
  const gstin = ctx.counterpartyGstin ?? ctx.original?.counterpartyGstin ?? null;
  const total = Money.fromJSON(p.total);
  const inherited = ctx.original?.supplyCategory;
  const category =
    inherited === 'b2b' || inherited === 'b2cl' || inherited === 'export'
      ? inherited
      : classifySupply({
          placeOfSupply: ctx.original?.placeOfSupply ?? null,
          counterpartyGstin: gstin,
          isInterState,
          total,
          buckets,
        });
  return {
    id: ctx.eventId,
    organizationId: asId<'OrganizationId'>(p.organizationId),
    period: TaxPeriod.fromIso(p.issuedAt, ctx.timeZone),
    documentType: 'credit_note',
    documentId: p.creditNoteId,
    documentNumber: p.creditNoteNumber,
    counterpartyId: p.customerId,
    counterpartyGstin: gstin,
    placeOfSupply: ctx.original?.placeOfSupply ?? null,
    supplyCategory: category,
    reverseCharge: ctx.original?.reverseCharge ?? false,
    isInterState: isInterState || (ctx.original?.isInterState ?? false),
    ...sumBuckets(buckets, currency),
    total,
    occurredAt: new Date(p.issuedAt),
    rateBuckets: buckets,
    hsnLines: [],
    reversedBy: null,
  };
}

export function ledgerEntryFromVendorBillRecorded(
  p: EventPayload<'VendorBillRecorded'>,
  ctx: EventContext,
): GstLedgerEntry {
  const currency = p.total.currency;
  const isInterState = isInterStateBreakup(p.taxBreakup);
  const buckets =
    p.taxBreakup.length > 0
      ? rateBucketsFromBreakup(p.taxBreakup, currency)
      : rateBucketsFromLines(p.lines, isInterState, currency);
  const total = Money.fromJSON(p.total);
  return {
    id: ctx.eventId,
    organizationId: asId<'OrganizationId'>(p.organizationId),
    period: TaxPeriod.fromIso(p.billDate, ctx.timeZone),
    documentType: 'vendor_bill',
    documentId: p.billId,
    documentNumber: p.billNumber,
    counterpartyId: p.vendorId,
    counterpartyGstin: ctx.counterpartyGstin,
    placeOfSupply: null,
    supplyCategory: classifySupply({
      placeOfSupply: null,
      counterpartyGstin: ctx.counterpartyGstin,
      isInterState,
      total,
      buckets,
    }),
    reverseCharge: p.reverseCharge,
    isInterState,
    ...sumBuckets(buckets, currency),
    total,
    occurredAt: new Date(p.billDate),
    rateBuckets: buckets,
    hsnLines: p.lines.map((line) => ({
      hsnSac: null,
      description: line.description,
      quantity: quantityFromJson(line.quantity),
      taxable: Money.fromJSON(line.taxableAmount),
      tax: Money.fromJSON(line.taxAmount),
    })),
    reversedBy: null,
  };
}
