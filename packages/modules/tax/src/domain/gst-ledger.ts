import { Money, type MoneyJson, type OrganizationId, type Quantity } from '@pravah/kernel';
import { impliedRateBasisPoints, isStandardGstRate, nearestStandardGstRate } from './rates';
import { FOREIGN_COUNTRY_CODE } from './state-codes';
import { type TaxPeriod } from './tax-period';
import { isTaxType, type TaxType } from './tax-types';

export const DOCUMENT_TYPES = ['invoice', 'credit_note', 'vendor_bill', 'debit_note'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** GSTR-1 sections a document lands in. Purchases reuse `b2b`/`b2cs` for registered/unregistered vendors. */
export const SUPPLY_CATEGORIES = ['b2b', 'b2cl', 'b2cs', 'export', 'nil', 'exempt'] as const;
export type SupplyCategory = (typeof SUPPLY_CATEGORIES)[number];

export const BUCKET_KINDS = ['taxable', 'nil', 'exempt'] as const;
export type BucketKind = (typeof BUCKET_KINDS)[number];

/** Inter-state supplies to unregistered persons above this value are reported invoice-wise (B2CL). */
export const B2CL_THRESHOLD_MINOR = 10_000_000n;

export interface DocumentRef {
  readonly documentType: DocumentType;
  readonly documentId: string;
}

/** A document's amounts at one combined GST rate; CGST and SGST halves are folded into one bucket. */
export interface RateBucket {
  readonly kind: BucketKind;
  readonly rateBasisPoints: bigint;
  readonly taxable: Money;
  readonly cgst: Money;
  readonly sgst: Money;
  readonly igst: Money;
  readonly cess: Money;
}

/** A line's HSN view, kept per document so the HSN summary can be rebuilt for any period. */
export interface HsnLine {
  readonly hsnSac: string | null;
  readonly description: string;
  readonly quantity: Quantity | null;
  readonly taxable: Money;
  readonly tax: Money;
}

export interface GstLedgerEntry {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly period: TaxPeriod;
  readonly documentType: DocumentType;
  readonly documentId: string;
  readonly documentNumber: string;
  readonly counterpartyId: string | null;
  readonly counterpartyGstin: string | null;
  readonly placeOfSupply: string | null;
  readonly supplyCategory: SupplyCategory;
  readonly reverseCharge: boolean;
  /** IGST heads were present (even at 0%), so the supply crossed state lines. */
  readonly isInterState: boolean;
  readonly taxable: Money;
  readonly cgst: Money;
  readonly sgst: Money;
  readonly igst: Money;
  readonly cess: Money;
  readonly total: Money;
  readonly occurredAt: Date;
  readonly rateBuckets: readonly RateBucket[];
  readonly hsnLines: readonly HsnLine[];
  /** Id of the event that voided the document; reversed rows stay for audit but leave every summary. */
  readonly reversedBy: string | null;
}

export function documentRef(documentType: DocumentType, documentId: string): DocumentRef {
  return { documentType, documentId };
}

export function isDocumentType(value: unknown): value is DocumentType {
  return typeof value === 'string' && (DOCUMENT_TYPES as readonly string[]).includes(value);
}

export function isSupplyCategory(value: unknown): value is SupplyCategory {
  return typeof value === 'string' && (SUPPLY_CATEGORIES as readonly string[]).includes(value);
}

export function isBucketKind(value: unknown): value is BucketKind {
  return typeof value === 'string' && (BUCKET_KINDS as readonly string[]).includes(value);
}

export function isReversed(entry: GstLedgerEntry): boolean {
  return entry.reversedBy !== null;
}

export function reverseEntry(entry: GstLedgerEntry, reversedBy: string): GstLedgerEntry {
  return { ...entry, reversedBy };
}

/** The breakup shape every sales and purchasing event carries. */
export interface BreakupRow {
  readonly taxType: string;
  readonly rateBasisPoints: string;
  readonly taxableAmount: MoneyJson;
  readonly taxAmount: MoneyJson;
}

interface MutableBucket {
  kind: BucketKind;
  rateBasisPoints: bigint;
  taxable: bigint;
  cgst: bigint;
  sgst: bigint;
  igst: bigint;
  cess: bigint;
}

const KIND_ORDER: Readonly<Record<BucketKind, number>> = { taxable: 0, nil: 1, exempt: 2 };

function combinedRate(taxType: TaxType, basisPoints: bigint): bigint {
  // The halves of the 0.25% slab floor to 12 bp each; doubling gives 24, which snaps back to the slab.
  const combined = taxType === 'CGST' || taxType === 'SGST' ? basisPoints * 2n : basisPoints;
  return isStandardGstRate(combined) ? combined : nearestStandardGstRate(combined);
}

function bigger(a: bigint, b: bigint): bigint {
  return a > b ? a : b;
}

/**
 * Folds a (type, rate) breakup into combined-rate buckets. CGST and SGST rows of one slab share a bucket
 * and their taxable value is counted once; cess rows attach to the taxable bucket with the same taxable
 * value, or are shared across taxable buckets by weight when none matches.
 */
export function rateBucketsFromBreakup(
  breakup: readonly BreakupRow[],
  currencyCode: string,
): RateBucket[] {
  const buckets = new Map<string, MutableBucket>();
  const cessRows: { taxable: bigint; amount: bigint }[] = [];
  const bucketFor = (kind: BucketKind, rate: bigint): MutableBucket => {
    const key = `${kind}:${rate}`;
    const found = buckets.get(key);
    if (found) return found;
    const created: MutableBucket = {
      kind,
      rateBasisPoints: rate,
      taxable: 0n,
      cgst: 0n,
      sgst: 0n,
      igst: 0n,
      cess: 0n,
    };
    buckets.set(key, created);
    return created;
  };
  for (const row of breakup) {
    if (!isTaxType(row.taxType)) continue;
    const taxable = BigInt(row.taxableAmount.amount);
    const amount = BigInt(row.taxAmount.amount);
    if (row.taxType === 'NONE') {
      bucketFor('exempt', 0n).taxable += taxable;
      continue;
    }
    if (row.taxType === 'CESS') {
      cessRows.push({ taxable, amount });
      continue;
    }
    const rate = combinedRate(row.taxType, BigInt(row.rateBasisPoints));
    const bucket = bucketFor(rate === 0n ? 'nil' : 'taxable', rate);
    bucket.taxable = bigger(bucket.taxable, taxable);
    if (row.taxType === 'CGST') bucket.cgst += amount;
    else if (row.taxType === 'SGST') bucket.sgst += amount;
    // IGST, and VAT from regimes without Indian heads, both report in the integrated column.
    else bucket.igst += amount;
  }
  for (const cess of cessRows) attachCess(buckets, bucketFor, cess);
  return [...buckets.values()]
    .sort(
      (a, b) =>
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || Number(a.rateBasisPoints - b.rateBasisPoints),
    )
    .map((b) => ({
      kind: b.kind,
      rateBasisPoints: b.rateBasisPoints,
      taxable: Money.of(b.taxable, currencyCode),
      cgst: Money.of(b.cgst, currencyCode),
      sgst: Money.of(b.sgst, currencyCode),
      igst: Money.of(b.igst, currencyCode),
      cess: Money.of(b.cess, currencyCode),
    }));
}

function attachCess(
  buckets: Map<string, MutableBucket>,
  bucketFor: (kind: BucketKind, rate: bigint) => MutableBucket,
  cess: { taxable: bigint; amount: bigint },
): void {
  const taxable = [...buckets.values()].filter((b) => b.kind === 'taxable');
  const exact = taxable.find((b) => b.taxable === cess.taxable);
  if (exact) {
    exact.cess += cess.amount;
    return;
  }
  if (taxable.length === 0) {
    const bucket = bucketFor('taxable', 0n);
    bucket.taxable = bigger(bucket.taxable, cess.taxable);
    bucket.cess += cess.amount;
    return;
  }
  const weightSum = taxable.reduce((acc, b) => acc + b.taxable, 0n);
  let remaining = cess.amount;
  taxable.forEach((bucket, i) => {
    const share =
      i === taxable.length - 1
        ? remaining
        : weightSum === 0n
          ? 0n
          : (cess.amount * bucket.taxable) / weightSum;
    bucket.cess += share;
    remaining -= share;
  });
}

/** When an event carries lines but no breakup, each line's implied rate becomes its bucket. */
export function rateBucketsFromLines(
  lines: readonly { taxableAmount: MoneyJson; taxAmount: MoneyJson }[],
  isInterState: boolean,
  currencyCode: string,
): RateBucket[] {
  const rows: BreakupRow[] = lines.flatMap((line) => {
    const taxable = BigInt(line.taxableAmount.amount);
    const tax = BigInt(line.taxAmount.amount);
    const rate = nearestStandardGstRate(impliedRateBasisPoints(taxable, tax));
    if (isInterState) {
      return [
        {
          taxType: 'IGST',
          rateBasisPoints: rate.toString(),
          taxableAmount: line.taxableAmount,
          taxAmount: line.taxAmount,
        },
      ];
    }
    const half = (rate / 2n).toString();
    const cgst = tax / 2n;
    return [
      {
        taxType: 'CGST',
        rateBasisPoints: half,
        taxableAmount: line.taxableAmount,
        taxAmount: { amount: cgst.toString(), currency: currencyCode },
      },
      {
        taxType: 'SGST',
        rateBasisPoints: half,
        taxableAmount: line.taxableAmount,
        taxAmount: { amount: (tax - cgst).toString(), currency: currencyCode },
      },
    ];
  });
  return rateBucketsFromBreakup(rows, currencyCode);
}

/**
 * Exports are zero-rated, not nil-rated: a 0% IGST head on an export stays in the taxable kind so the
 * value reports under zero-rated supplies rather than in the nil table.
 */
export function zeroRatedAsTaxable(buckets: readonly RateBucket[]): RateBucket[] {
  const merged = new Map<string, RateBucket>();
  for (const bucket of buckets) {
    const next = bucket.kind === 'nil' ? { ...bucket, kind: 'taxable' as const } : bucket;
    const key = `${next.kind}:${next.rateBasisPoints}`;
    const existing = merged.get(key);
    merged.set(
      key,
      existing
        ? {
            ...existing,
            taxable: existing.taxable.add(next.taxable),
            cgst: existing.cgst.add(next.cgst),
            sgst: existing.sgst.add(next.sgst),
            igst: existing.igst.add(next.igst),
            cess: existing.cess.add(next.cess),
          }
        : next,
    );
  }
  return [...merged.values()].sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || Number(a.rateBasisPoints - b.rateBasisPoints),
  );
}

export function isInterStateBreakup(breakup: readonly BreakupRow[]): boolean {
  return breakup.some((row) => row.taxType === 'IGST');
}

export function sumBuckets(buckets: readonly RateBucket[], currencyCode: string) {
  const zero = Money.zero(currencyCode);
  return buckets.reduce(
    (acc, b) => ({
      taxable: acc.taxable.add(b.taxable),
      cgst: acc.cgst.add(b.cgst),
      sgst: acc.sgst.add(b.sgst),
      igst: acc.igst.add(b.igst),
      cess: acc.cess.add(b.cess),
    }),
    { taxable: zero, cgst: zero, sgst: zero, igst: zero, cess: zero },
  );
}

export interface ClassifyInput {
  readonly placeOfSupply: string | null;
  readonly counterpartyGstin: string | null;
  readonly isInterState: boolean;
  readonly total: Money;
  readonly buckets: readonly RateBucket[];
}

/** Which GSTR-1 section a document belongs to, judged by its taxable part. */
export function classifySupply(input: ClassifyInput): SupplyCategory {
  if (input.placeOfSupply === FOREIGN_COUNTRY_CODE) return 'export';
  const hasTaxable = input.buckets.some((b) => b.kind === 'taxable' && !b.taxable.isZero());
  if (hasTaxable) {
    if (input.counterpartyGstin !== null) return 'b2b';
    if (input.isInterState && input.total.amount > B2CL_THRESHOLD_MINOR) return 'b2cl';
    return 'b2cs';
  }
  return input.buckets.some((b) => b.kind === 'nil') ? 'nil' : 'exempt';
}
