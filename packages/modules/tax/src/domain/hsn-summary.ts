import { Money, Quantity, divideRounded, type UnitCode } from '@pravah/kernel';
import { type DocumentType, type GstLedgerEntry, type HsnLine, isReversed } from './gst-ledger';
import { isServiceCode } from './hsn';
import { impliedRateBasisPoints, nearestStandardGstRate } from './rates';
import { type TaxPeriod } from './tax-period';

/** GSTN unit quantity codes for the kernel's units; time-based units have no UQC and report as OTH. */
export const UQC_BY_UNIT: Readonly<Record<UnitCode, string>> = {
  pcs: 'PCS',
  unit: 'UNT',
  kg: 'KGS',
  g: 'GMS',
  l: 'LTR',
  ml: 'MLT',
  m: 'MTR',
  cm: 'CMS',
  sqft: 'SQF',
  box: 'BOX',
  dozen: 'DOZ',
  pack: 'PAC',
  hr: 'OTH',
  min: 'OTH',
  day: 'OTH',
  set: 'SET',
  pair: 'PRS',
};

/** Services carry no quantity in the HSN table. */
export const SERVICE_UQC = 'NA';

export interface HsnSummaryRow {
  readonly hsnSac: string;
  readonly description: string;
  readonly uqc: string;
  readonly quantity: Quantity | null;
  readonly rateBasisPoints: bigint;
  readonly taxable: Money;
  readonly igst: Money;
  readonly cgst: Money;
  readonly sgst: Money;
  readonly cess: Money;
  readonly documentCount: number;
}

export interface HsnSummaryTotals {
  readonly taxable: Money;
  readonly igst: Money;
  readonly cgst: Money;
  readonly sgst: Money;
  readonly cess: Money;
}

export interface HsnSummary {
  readonly period: TaxPeriod;
  readonly rows: readonly HsnSummaryRow[];
  readonly totals: HsnSummaryTotals;
}

export interface HsnSummaryOptions {
  /** Which documents feed the table; GSTR-1 table 12 covers outward invoices. */
  readonly documentTypes?: readonly DocumentType[] | undefined;
  readonly currency?: string | undefined;
}

const DEFAULT_DOCUMENT_TYPES: readonly DocumentType[] = ['invoice'];

interface Split {
  readonly rateBasisPoints: bigint;
  readonly igst: bigint;
  readonly cgst: bigint;
  readonly sgst: bigint;
  readonly cess: bigint;
}

/**
 * Events carry one tax amount per line, so the heads are derived: cess is the line's share of the
 * document's cess, the rest is IGST on inter-state documents or split evenly between CGST and SGST.
 * The rate is the implied rate snapped to the nearest rate the document actually used.
 */
export function splitLineTax(entry: GstLedgerEntry, line: HsnLine): Split {
  const documentTax = entry.cgst.amount + entry.sgst.amount + entry.igst.amount + entry.cess.amount;
  const cess =
    entry.cess.isZero() || documentTax === 0n
      ? 0n
      : divideRounded(line.tax.amount * entry.cess.amount, documentTax, 'HALF_UP');
  const gst = line.tax.amount - cess;
  const implied = impliedRateBasisPoints(line.taxable.amount, gst);
  const candidates = entry.rateBuckets
    .filter((b) => b.kind !== 'exempt')
    .map((b) => b.rateBasisPoints);
  const rate =
    candidates.length === 0
      ? nearestStandardGstRate(implied)
      : nearestCandidate(candidates, implied);
  if (entry.isInterState) return { rateBasisPoints: rate, igst: gst, cgst: 0n, sgst: 0n, cess };
  const cgst = divideRounded(gst, 2n, 'HALF_UP');
  return { rateBasisPoints: rate, igst: 0n, cgst, sgst: gst - cgst, cess };
}

function nearestCandidate(candidates: readonly bigint[], value: bigint): bigint {
  let best = candidates[0] ?? 0n;
  let bestDistance = -1n;
  for (const c of candidates) {
    const d = c > value ? c - value : value - c;
    if (bestDistance < 0n || d < bestDistance) {
      best = c;
      bestDistance = d;
    }
  }
  return best;
}

export function uqcFor(hsnSac: string, quantity: Quantity | null): string {
  if (isServiceCode(hsnSac)) return SERVICE_UQC;
  if (quantity === null) return 'OTH';
  return UQC_BY_UNIT[quantity.unit];
}

interface MutableRow {
  hsnSac: string;
  description: string;
  uqc: string;
  unit: UnitCode | null;
  scaled: bigint;
  rateBasisPoints: bigint;
  taxable: bigint;
  igst: bigint;
  cgst: bigint;
  sgst: bigint;
  cess: bigint;
  documents: Set<string>;
}

/** Table 12 of GSTR-1: per (HSN, rate, unit), quantities and tax heads, for one period's documents. */
export function buildHsnSummary(
  period: TaxPeriod,
  entries: readonly GstLedgerEntry[],
  options: HsnSummaryOptions = {},
): HsnSummary {
  const types = options.documentTypes ?? DEFAULT_DOCUMENT_TYPES;
  const currency = options.currency ?? entries[0]?.taxable.currency.code ?? 'INR';
  const rows = new Map<string, MutableRow>();
  for (const entry of entries) {
    if (!entry.period.equals(period) || isReversed(entry) || !types.includes(entry.documentType))
      continue;
    const sign = entry.documentType === 'credit_note' ? -1n : 1n;
    for (const line of entry.hsnLines) {
      const hsnSac = line.hsnSac ?? '';
      const split = splitLineTax(entry, line);
      const service = hsnSac !== '' && isServiceCode(hsnSac);
      const uqc =
        hsnSac === ''
          ? line.quantity
            ? UQC_BY_UNIT[line.quantity.unit]
            : 'OTH'
          : uqcFor(hsnSac, line.quantity);
      const key = `${hsnSac}|${split.rateBasisPoints}|${uqc}`;
      const row = rows.get(key) ?? {
        hsnSac,
        description: line.description,
        uqc,
        unit: service || line.quantity === null ? null : line.quantity.unit,
        scaled: 0n,
        rateBasisPoints: split.rateBasisPoints,
        taxable: 0n,
        igst: 0n,
        cgst: 0n,
        sgst: 0n,
        cess: 0n,
        documents: new Set<string>(),
      };
      if (!service && line.quantity !== null && row.unit === line.quantity.unit) {
        row.scaled += sign * line.quantity.scaled;
      }
      row.taxable += sign * line.taxable.amount;
      row.igst += sign * split.igst;
      row.cgst += sign * split.cgst;
      row.sgst += sign * split.sgst;
      row.cess += sign * split.cess;
      row.documents.add(entry.documentId);
      rows.set(key, row);
    }
  }
  const out: HsnSummaryRow[] = [...rows.values()]
    .sort(
      (a, b) =>
        a.hsnSac.localeCompare(b.hsnSac) ||
        Number(a.rateBasisPoints - b.rateBasisPoints) ||
        a.uqc.localeCompare(b.uqc),
    )
    .map((r) => ({
      hsnSac: r.hsnSac,
      description: r.description,
      uqc: r.uqc,
      quantity: r.unit === null ? null : Quantity.fromScaled(r.scaled, r.unit),
      rateBasisPoints: r.rateBasisPoints,
      taxable: Money.of(r.taxable, currency),
      igst: Money.of(r.igst, currency),
      cgst: Money.of(r.cgst, currency),
      sgst: Money.of(r.sgst, currency),
      cess: Money.of(r.cess, currency),
      documentCount: r.documents.size,
    }));
  const zero = Money.zero(currency);
  const empty: HsnSummaryTotals = { taxable: zero, igst: zero, cgst: zero, sgst: zero, cess: zero };
  const totals = out.reduce<HsnSummaryTotals>(
    (acc, r) => ({
      taxable: acc.taxable.add(r.taxable),
      igst: acc.igst.add(r.igst),
      cgst: acc.cgst.add(r.cgst),
      sgst: acc.sgst.add(r.sgst),
      cess: acc.cess.add(r.cess),
    }),
    empty,
  );
  return { period, rows: out, totals };
}
