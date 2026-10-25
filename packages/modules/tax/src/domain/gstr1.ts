import { Money } from '@pravah/kernel';
import {
  isReversed,
  type DocumentType,
  type GstLedgerEntry,
  type RateBucket,
  type SupplyCategory,
} from './gst-ledger';
import { buildHsnSummary, type HsnSummary } from './hsn-summary';
import { addHeads, subtractHeads, sumHeads, zeroHeads, type TaxHeads } from './tax-heads';
import { type TaxPeriod } from './tax-period';

export const NIL_SUPPLY_TYPES = ['INTRB2B', 'INTRAB2B', 'INTRB2C', 'INTRAB2C'] as const;
export type NilSupplyType = (typeof NIL_SUPPLY_TYPES)[number];

export interface Gstr1Document {
  readonly documentType: DocumentType;
  readonly documentId: string;
  readonly documentNumber: string;
  readonly issuedAt: Date;
  readonly placeOfSupply: string | null;
  readonly reverseCharge: boolean;
  readonly counterpartyGstin: string | null;
  readonly supplyCategory: SupplyCategory;
  readonly value: Money;
  /** Taxable buckets only; nil and exempt parts report in the nil table. */
  readonly items: readonly RateBucket[];
}

export interface Gstr1B2bGroup {
  readonly gstin: string;
  readonly documents: readonly Gstr1Document[];
}

export interface Gstr1B2clGroup {
  readonly placeOfSupply: string;
  readonly documents: readonly Gstr1Document[];
}

export interface Gstr1B2csRow extends TaxHeads {
  readonly placeOfSupply: string;
  readonly supplyType: 'INTRA' | 'INTER';
  readonly rateBasisPoints: bigint;
}

export interface Gstr1NilRow {
  readonly supplyType: NilSupplyType;
  readonly nilRated: Money;
  readonly exempt: Money;
  /** Not distinguishable from exempt in the events; always zero until lines carry a supply type. */
  readonly nonGst: Money;
}

export interface Gstr1Totals extends TaxHeads {
  readonly invoices: number;
  readonly creditNotes: number;
  readonly debitNotes: number;
  readonly value: Money;
}

export interface Gstr1Summary {
  readonly period: TaxPeriod;
  readonly b2b: readonly Gstr1B2bGroup[];
  readonly b2cl: readonly Gstr1B2clGroup[];
  /** Table 7: small B2C supplies per place of supply and rate, net of their credit and debit notes. */
  readonly b2cs: readonly Gstr1B2csRow[];
  readonly exports: readonly Gstr1Document[];
  /** Table 9B registered: notes on B2B supplies, grouped by the recipient's GSTIN. */
  readonly cdnr: readonly Gstr1B2bGroup[];
  /** Table 9B unregistered: notes on B2CL supplies and exports only. */
  readonly cdnur: readonly Gstr1Document[];
  readonly nil: readonly Gstr1NilRow[];
  readonly hsn: HsnSummary;
  readonly totals: Gstr1Totals;
}

const OUTWARD: readonly DocumentType[] = ['invoice', 'credit_note', 'debit_note'];

function toDocument(entry: GstLedgerEntry): Gstr1Document {
  return {
    documentType: entry.documentType,
    documentId: entry.documentId,
    documentNumber: entry.documentNumber,
    issuedAt: entry.occurredAt,
    placeOfSupply: entry.placeOfSupply,
    reverseCharge: entry.reverseCharge,
    counterpartyGstin: entry.counterpartyGstin,
    supplyCategory: entry.supplyCategory,
    value: entry.total,
    items: entry.rateBuckets.filter((b) => b.kind === 'taxable'),
  };
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = out.get(key) ?? [];
    list.push(item);
    out.set(key, list);
  }
  return out;
}

function byNumber(a: Gstr1Document, b: Gstr1Document): number {
  return (
    a.issuedAt.getTime() - b.issuedAt.getTime() || a.documentNumber.localeCompare(b.documentNumber)
  );
}

function nilSupplyType(entry: GstLedgerEntry): NilSupplyType {
  const registered = entry.counterpartyGstin !== null;
  if (entry.isInterState) return registered ? 'INTRB2B' : 'INTRB2C';
  return registered ? 'INTRAB2B' : 'INTRAB2C';
}

/**
 * GSTR-1 for one period from the ledger: sections by counterparty type, aggregated B2CS, notes, nil
 * table, HSN. A note follows the section of the supply it amends: B2B notes go to CDNR, B2CL and export
 * notes to CDNUR, notes on small B2C supplies are netted into B2CS (they have no CDNUR type) and notes
 * on nil-rated or exempt supplies only adjust the nil table.
 */
export function buildGstr1Summary(
  period: TaxPeriod,
  entries: readonly GstLedgerEntry[],
): Gstr1Summary {
  const scoped = entries.filter(
    (e) => e.period.equals(period) && !isReversed(e) && OUTWARD.includes(e.documentType),
  );
  const currency = scoped[0]?.total.currency.code ?? 'INR';
  const invoices = scoped.filter((e) => e.documentType === 'invoice');
  const notes = scoped.filter((e) => e.documentType !== 'invoice');

  const b2b = [
    ...groupBy(
      invoices.filter((e) => e.supplyCategory === 'b2b'),
      (e) => e.counterpartyGstin ?? '',
    ).entries(),
  ]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([gstin, docs]) => ({ gstin, documents: docs.map(toDocument).sort(byNumber) }));
  const b2cl = [
    ...groupBy(
      invoices.filter((e) => e.supplyCategory === 'b2cl'),
      (e) => e.placeOfSupply ?? '',
    ).entries(),
  ]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([placeOfSupply, docs]) => ({
      placeOfSupply,
      documents: docs.map(toDocument).sort(byNumber),
    }));
  const b2cs = buildB2cs(
    scoped.filter((e) => e.supplyCategory === 'b2cs'),
    currency,
  );
  const exports = invoices
    .filter((e) => e.supplyCategory === 'export')
    .map(toDocument)
    .sort(byNumber);
  const cdnr = [
    ...groupBy(
      notes.filter((e) => e.supplyCategory === 'b2b'),
      (e) => e.counterpartyGstin ?? '',
    ).entries(),
  ]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([gstin, docs]) => ({ gstin, documents: docs.map(toDocument).sort(byNumber) }));
  const cdnur = notes
    .filter((e) => e.supplyCategory === 'b2cl' || e.supplyCategory === 'export')
    .map(toDocument)
    .sort(byNumber);
  const nil = buildNil(scoped, currency);
  const hsn = buildHsnSummary(period, entries, { currency });

  let totals: TaxHeads = zeroHeads(currency);
  let value = Money.zero(currency);
  let creditNotes = 0;
  let debitNotes = 0;
  for (const entry of scoped) {
    const heads = sumHeads(entry.rateBuckets, currency);
    if (entry.documentType === 'credit_note') {
      creditNotes += 1;
      totals = subtractHeads(totals, heads);
      value = value.subtract(entry.total);
    } else {
      if (entry.documentType === 'debit_note') debitNotes += 1;
      totals = addHeads(totals, heads);
      value = value.add(entry.total);
    }
  }
  return {
    period,
    b2b,
    b2cl,
    b2cs,
    exports,
    cdnr,
    cdnur,
    nil,
    hsn,
    totals: { ...totals, invoices: invoices.length, creditNotes, debitNotes, value },
  };
}

/** Invoices add, debit notes add, credit notes subtract: table 7 reports the net per POS and rate. */
function buildB2cs(entries: readonly GstLedgerEntry[], currency: string): Gstr1B2csRow[] {
  const rows = new Map<string, Gstr1B2csRow>();
  for (const entry of entries) {
    const supplyType = entry.isInterState ? 'INTER' : 'INTRA';
    const placeOfSupply = entry.placeOfSupply ?? '';
    for (const bucket of entry.rateBuckets) {
      if (bucket.kind !== 'taxable') continue;
      const key = `${placeOfSupply}|${supplyType}|${bucket.rateBasisPoints}`;
      const base = rows.get(key) ?? zeroHeads(currency);
      const heads =
        entry.documentType === 'credit_note' ? subtractHeads(base, bucket) : addHeads(base, bucket);
      rows.set(key, {
        ...heads,
        placeOfSupply,
        supplyType,
        rateBasisPoints: bucket.rateBasisPoints,
      });
    }
  }
  return [...rows.values()].sort(
    (a, b) =>
      a.placeOfSupply.localeCompare(b.placeOfSupply) ||
      a.supplyType.localeCompare(b.supplyType) ||
      Number(a.rateBasisPoints - b.rateBasisPoints),
  );
}

function buildNil(entries: readonly GstLedgerEntry[], currency: string): Gstr1NilRow[] {
  const zero = Money.zero(currency);
  const rows = new Map<NilSupplyType, Gstr1NilRow>(
    NIL_SUPPLY_TYPES.map((t) => [t, { supplyType: t, nilRated: zero, exempt: zero, nonGst: zero }]),
  );
  for (const entry of entries) {
    const sign = entry.documentType === 'credit_note' ? -1n : 1n;
    const type = nilSupplyType(entry);
    const row = rows.get(type);
    if (!row) continue;
    let nilRated = row.nilRated;
    let exempt = row.exempt;
    for (const bucket of entry.rateBuckets) {
      const signed = Money.of(bucket.taxable.amount * sign, currency);
      if (bucket.kind === 'nil') nilRated = nilRated.add(signed);
      if (bucket.kind === 'exempt') exempt = exempt.add(signed);
    }
    rows.set(type, { ...row, nilRated, exempt });
  }
  return NIL_SUPPLY_TYPES.map(
    (t) => rows.get(t) ?? { supplyType: t, nilRated: zero, exempt: zero, nonGst: zero },
  );
}
