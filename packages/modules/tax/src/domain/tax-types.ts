import { type Money, type Quantity } from '@pravah/kernel';

/**
 * Tax heads a line can carry. `CGST`/`SGST` for intra-state Indian supplies, `IGST` for inter-state,
 * `CESS` for compensation cess, `VAT` for regimes registered later, `NONE` for supplies that carry no tax
 * (exempt, nil-rated, non-GST, composition). The list mirrors the events catalog's `TaxTypeSchema`.
 */
export const TAX_TYPES = ['CGST', 'SGST', 'IGST', 'CESS', 'VAT', 'NONE'] as const;
export type TaxType = (typeof TAX_TYPES)[number];

/** GST supply classes. Only `taxable` lines attract tax; the others are still reported. */
export const SUPPLY_TYPES = ['taxable', 'exempt', 'nil_rated', 'non_gst'] as const;
export type SupplyType = (typeof SUPPLY_TYPES)[number];

/**
 * `line`: every line's tax is rounded to the paisa and the breakup sums the lines.
 * `invoice`: tax is computed once per (type, rate) group on the summed taxable value and then shared back
 * to the lines, so the breakup carries at most one rounding per group.
 */
export const ROUNDING_POLICIES = ['line', 'invoice'] as const;
export type RoundingPolicy = (typeof ROUNDING_POLICIES)[number];

/** Languages `amountInWords` speaks. */
export const TAX_LOCALES = ['en', 'hi'] as const;
export type TaxLocale = (typeof TAX_LOCALES)[number];

/** A tax invoice charges tax; a bill of supply (composition, fully exempt) does not. */
export const DOCUMENT_KINDS = ['tax_invoice', 'bill_of_supply'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** Combined GST slabs in basis points: 0, 0.25, 3, 5, 12, 18, 28 and 40 percent. */
export const STANDARD_GST_RATES_BP: readonly bigint[] = [
  0n,
  25n,
  300n,
  500n,
  1200n,
  1800n,
  2800n,
  4000n,
];

export const MAX_RATE_BASIS_POINTS = 10_000n;

export interface TaxLineInput {
  readonly lineId: string;
  /**
   * The line amount: the taxable value when `isInclusive` is false, the tax-inclusive line total when
   * it is true. Unit price times quantity is the caller's job; `quantity` only drives per-unit cess.
   */
  readonly taxableAmountOrPrice: Money;
  readonly quantity: Quantity;
  /** Combined GST rate (CGST + SGST, or IGST) in basis points: 18% is 1800. */
  readonly rateBasisPoints: bigint;
  /** Ad valorem compensation cess in basis points. */
  readonly cessBasisPoints: bigint;
  /** Specific compensation cess per unit of `quantity` (tobacco, coal, aerated water). */
  readonly cessPerUnit?: Money | undefined;
  readonly isInclusive: boolean;
  readonly supplyType: SupplyType;
  /** Optional HSN/SAC for previews that feed an HSN summary. */
  readonly hsnSac?: string | undefined;
}

export interface TaxInput {
  /** GST state code of the supplier's registration, e.g. '27' for Maharashtra. */
  readonly supplierStateCode: string;
  /** GST state code of the place of supply; '96' is a foreign country (export), '97' other territory. */
  readonly placeOfSupplyStateCode: string;
  /** Composition dealers issue a bill of supply and charge no tax. */
  readonly isComposition: boolean;
  /** Tax is computed but payable by the recipient; the supplier does not collect it. */
  readonly reverseCharge: boolean;
  readonly rounding: RoundingPolicy;
  /** Round the invoice total to the nearest rupee with a round-off line. Default true. */
  readonly roundTotal?: boolean | undefined;
  /** Language for `totalInWords`. Default English. */
  readonly locale?: TaxLocale | undefined;
  readonly lines: readonly TaxLineInput[];
}

export interface TaxComponent {
  readonly taxType: TaxType;
  /** The component's own rate in whole basis points (CGST at 9% is 900). */
  readonly rateBasisPoints: bigint;
  /**
   * The component's exact rate as a decimal percent string ('9', '0.125'). CGST and SGST halves of the
   * 0.25% slab cannot be written in whole basis points, so this string is the display source of truth.
   */
  readonly ratePercent: string;
  readonly amount: Money;
}

export interface TaxLineResult {
  readonly lineId: string;
  readonly supplyType: SupplyType;
  readonly hsnSac: string | null;
  readonly quantity: Quantity;
  readonly taxableAmount: Money;
  readonly taxes: readonly TaxComponent[];
  readonly taxAmount: Money;
  /** Taxable amount plus every component, whether or not the recipient pays the tax. */
  readonly total: Money;
}

/** One row of the tax breakup table: a (type, rate) group across all lines. */
export interface TaxBreakupLine {
  readonly taxType: TaxType;
  readonly rateBasisPoints: bigint;
  readonly ratePercent: string;
  readonly taxableAmount: Money;
  readonly taxAmount: Money;
}

/** Withholding taxes deducted (TDS) or collected (TCS) on top of GST. Zero until the hooks are built. */
export interface WithholdingResult {
  readonly tds: Money;
  readonly tcs: Money;
}

export interface TaxResult {
  readonly documentKind: DocumentKind;
  readonly isInterState: boolean;
  readonly reverseCharge: boolean;
  readonly lines: readonly TaxLineResult[];
  /** Grouped by (type, rate), ordered CGST, SGST, IGST, CESS, VAT, NONE then by rate. */
  readonly breakup: readonly TaxBreakupLine[];
  readonly taxableTotal: Money;
  /** Every tax component across every line, whoever pays it. */
  readonly taxTotal: Money;
  /** Tax the recipient pays directly to the government under reverse charge; zero otherwise. */
  readonly taxPayableByRecipient: Money;
  /** `taxableTotal + taxTotal` (or `taxableTotal` under reverse charge) before rounding. */
  readonly subtotal: Money;
  /** `grandTotal - subtotal`; between -50 and +50 paise when rounding is on, zero otherwise. */
  readonly roundOff: Money;
  /** The amount payable to the supplier. */
  readonly grandTotal: Money;
  readonly withholding: WithholdingResult;
  readonly totalInWords: string;
}

const TAX_TYPE_ORDER: Readonly<Record<TaxType, number>> = {
  CGST: 0,
  SGST: 1,
  IGST: 2,
  CESS: 3,
  VAT: 4,
  NONE: 5,
};

export function compareTaxTypes(a: TaxType, b: TaxType): number {
  return TAX_TYPE_ORDER[a] - TAX_TYPE_ORDER[b];
}

export function isTaxType(value: unknown): value is TaxType {
  return typeof value === 'string' && (TAX_TYPES as readonly string[]).includes(value);
}

export function isSupplyType(value: unknown): value is SupplyType {
  return typeof value === 'string' && (SUPPLY_TYPES as readonly string[]).includes(value);
}
