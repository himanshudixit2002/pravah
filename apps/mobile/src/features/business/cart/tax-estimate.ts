import { Money, divideRounded } from '@pravah/kernel';
import { allocateByWeights } from './allocation';

/** Rates are basis points (1800 = 18%), the catalog's `taxRateBasisPoints`/`cessBasisPoints`. */
export interface LineTaxInput {
  /** The line after its own and its share of the bill discounts. */
  readonly net: Money;
  readonly rateBasisPoints: number;
  readonly cessBasisPoints: number;
  /** The price already contains the tax (MRP-style retail prices). */
  readonly inclusive: boolean;
}

export interface LineTaxEstimate {
  readonly taxable: Money;
  readonly cgst: Money;
  readonly sgst: Money;
  readonly cess: Money;
  readonly tax: Money;
  /** Taxable value plus tax: what the line adds to the bill before rounding. */
  readonly total: Money;
}

const BASIS = 10_000n;

/** One head's share of the taxable value, half-up to the paisa (the tax module's `applyHeadRate`). */
function headAmount(taxableMinor: bigint, numerator: bigint, divisor: bigint): bigint {
  return divideRounded(taxableMinor * numerator, BASIS * divisor, 'HALF_UP');
}

/**
 * GST for one line the way the tax module computes the usual counter sale: intra-state (CGST and
 * SGST each half of the slab), ad valorem cess on top, line rounding, half-up to the paisa, and an
 * inclusive price backed out to its taxable value with the remainder shared across the heads by
 * their rates. The issued invoice is priced again on the server with the organization's settings
 * (place of supply, invoice-level rounding, composition scheme); its figures are the ones printed.
 */
export function estimateLineTax(input: LineTaxInput): LineTaxEstimate {
  const { net } = input;
  const rate = BigInt(input.rateBasisPoints);
  const cessRate = BigInt(input.cessBasisPoints);
  const zero = Money.zero(net.currency);
  if (!input.inclusive) {
    const cgst = Money.of(headAmount(net.amount, rate, 2n), net.currency);
    const sgst = Money.of(headAmount(net.amount, rate, 2n), net.currency);
    const cess =
      cessRate > 0n ? Money.of(headAmount(net.amount, cessRate, 1n), net.currency) : zero;
    const tax = cgst.add(sgst).add(cess);
    return { taxable: net, cgst, sgst, cess, tax, total: net.add(tax) };
  }
  const taxableMinor = divideRounded(net.amount * BASIS, BASIS + rate + cessRate, 'HALF_UP');
  const taxable = Money.of(taxableMinor, net.currency);
  const pool = net.subtract(taxable);
  // Half-rate heads weigh their numerator, whole-rate heads (cess) twice theirs: a common
  // denominator of two, exactly as the tax module shares an inclusive line's tax.
  const weights = cessRate > 0n ? [rate, rate, cessRate * 2n] : [rate, rate];
  const [cgst = zero, sgst = zero, cess = zero] = allocateByWeights(pool, weights);
  const tax = cgst.add(sgst).add(cess);
  return { taxable, cgst, sgst, cess, tax, total: taxable.add(tax) };
}
