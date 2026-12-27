import { type Money, type Quantity } from '@pravah/kernel';
import { type LineTax, type SupplyType, type TaxHead } from './line';

/**
 * The domain's view of a tax calculation. The domain cannot import the tax module, so it states
 * what it needs; the application adapts the tax module's `TaxCalculator` to `TaxEngine` (ports).
 */
export type RoundingPolicy = 'line' | 'invoice';
export type DocumentKind = 'tax_invoice' | 'bill_of_supply';

export interface TaxRequestLine {
  readonly lineId: string;
  /** Net amount after discounts: taxable value, or the tax-inclusive total when `isInclusive`. */
  readonly amount: Money;
  readonly quantity: Quantity;
  readonly rateBasisPoints: bigint;
  readonly cessBasisPoints: bigint;
  readonly isInclusive: boolean;
  readonly supplyType: SupplyType;
  readonly hsnSac: string | null;
}

export interface TaxRequest {
  readonly supplierStateCode: string;
  readonly placeOfSupplyStateCode: string;
  readonly isComposition: boolean;
  readonly reverseCharge: boolean;
  readonly rounding: RoundingPolicy;
  /** Invoices round the total to the rupee; credit notes do not (their event has no round-off). */
  readonly roundTotal: boolean;
  readonly lines: readonly TaxRequestLine[];
}

export interface ComputedLineTax {
  readonly lineId: string;
  readonly taxable: Money;
  readonly taxes: readonly LineTax[];
  readonly tax: Money;
  readonly total: Money;
}

/** One row of the breakup table: a (head, rate) group across all lines. */
export interface BreakupRow {
  readonly taxType: TaxHead;
  readonly rateBasisPoints: bigint;
  readonly ratePercent: string;
  readonly taxable: Money;
  readonly tax: Money;
}

export interface TaxComputation {
  readonly documentKind: DocumentKind;
  readonly isInterState: boolean;
  readonly lines: readonly ComputedLineTax[];
  readonly breakup: readonly BreakupRow[];
  readonly taxableTotal: Money;
  readonly taxTotal: Money;
  readonly roundOff: Money;
  readonly grandTotal: Money;
  readonly amountInWords: string;
}
