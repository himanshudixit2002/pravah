import { Money } from '@pravah/kernel';
import { type RateBucket } from './gst-ledger';

/** Taxable value plus the four GST heads: the row shape of every return table. */
export interface TaxHeads {
  readonly taxable: Money;
  readonly igst: Money;
  readonly cgst: Money;
  readonly sgst: Money;
  readonly cess: Money;
}

export function zeroHeads(currency: string): TaxHeads {
  const zero = Money.zero(currency);
  return { taxable: zero, igst: zero, cgst: zero, sgst: zero, cess: zero };
}

export function addHeads(a: TaxHeads, b: TaxHeads): TaxHeads {
  return {
    taxable: a.taxable.add(b.taxable),
    igst: a.igst.add(b.igst),
    cgst: a.cgst.add(b.cgst),
    sgst: a.sgst.add(b.sgst),
    cess: a.cess.add(b.cess),
  };
}

export function subtractHeads(a: TaxHeads, b: TaxHeads): TaxHeads {
  return {
    taxable: a.taxable.subtract(b.taxable),
    igst: a.igst.subtract(b.igst),
    cgst: a.cgst.subtract(b.cgst),
    sgst: a.sgst.subtract(b.sgst),
    cess: a.cess.subtract(b.cess),
  };
}

export function headsOf(bucket: RateBucket): TaxHeads {
  return {
    taxable: bucket.taxable,
    igst: bucket.igst,
    cgst: bucket.cgst,
    sgst: bucket.sgst,
    cess: bucket.cess,
  };
}

/** Sums the buckets of one kind (or all) of a document. */
export function sumHeads(
  buckets: readonly RateBucket[],
  currency: string,
  kind?: RateBucket['kind'],
): TaxHeads {
  return buckets
    .filter((b) => kind === undefined || b.kind === kind)
    .reduce((acc, b) => addHeads(acc, headsOf(b)), zeroHeads(currency));
}

export function taxOf(heads: TaxHeads): Money {
  return heads.igst.add(heads.cgst).add(heads.sgst).add(heads.cess);
}
