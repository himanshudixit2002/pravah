import {
  err,
  isUnitCode,
  isUuid,
  ok,
  type DomainError,
  type Money,
  type MoneyJson,
  type Quantity,
  type Result,
  type UnitCode,
} from '@pravah/kernel';
import { validateDiscount, type Discount } from './discount';
import { SalesErrors } from './errors';
import { type CategoryId, type ProductId, type VariantId } from './ids';

/** GST supply classes; only `taxable` lines attract tax (same vocabulary as the tax module). */
export const SUPPLY_TYPES = ['taxable', 'exempt', 'nil_rated', 'non_gst'] as const;
export type SupplyType = (typeof SUPPLY_TYPES)[number];

/** Tax heads a line can carry; mirrors the events catalog's `TaxTypeSchema`. */
export const TAX_HEADS = ['CGST', 'SGST', 'IGST', 'CESS', 'VAT', 'NONE'] as const;
export type TaxHead = (typeof TAX_HEADS)[number];

export const LINE_LIMITS = {
  maxLines: 200,
  maxDescription: 500,
  maxRateBasisPoints: 10_000n,
  /** One billion units at three decimals: far above any shop, far below bigint and JSON limits. */
  maxQuantityScaled: 1_000_000_000_000n,
} as const;

const HSN_SAC = /^\d{4,8}$/;

/**
 * Product facts copied onto a document line when it is created (the catalog's `ProductSnapshot`),
 * so later catalog edits never rewrite an invoice.
 */
export interface LineSnapshot {
  readonly productId: string;
  readonly variantId: string;
  readonly productType: 'product' | 'service';
  readonly name: string;
  readonly variantName: string | null;
  readonly sku: string | null;
  readonly barcode: string | null;
  readonly hsnSac: string | null;
  readonly unit: UnitCode;
  readonly taxRateBasisPoints: number;
  readonly cessBasisPoints: number;
  readonly isTaxInclusive: boolean;
  readonly sellingPrice: MoneyJson;
  readonly mrp: MoneyJson | null;
  readonly categoryId: string | null;
  readonly categoryPath: string | null;
}

/** A line as the editor, the POS cart or a source document describes it, before tax. */
export interface LineInput {
  readonly id: string;
  readonly productId: ProductId | null;
  readonly variantId: VariantId | null;
  readonly categoryId: CategoryId | null;
  readonly description: string;
  readonly hsnSac: string | null;
  readonly quantity: Quantity;
  readonly unitPrice: Money;
  /** True when `unitPrice` already includes GST (MRP-style retail prices). */
  readonly priceIncludesTax: boolean;
  readonly discount: Discount | null;
  /** Combined GST rate (CGST + SGST, or IGST) in basis points: 18% is 1800. */
  readonly taxRateBasisPoints: bigint;
  readonly cessBasisPoints: bigint;
  readonly supplyType: SupplyType;
  readonly snapshot: LineSnapshot | null;
  readonly batchId: string | null;
}

/** One tax component of a line (CGST at 9%, SGST at 9%, ...). */
export interface LineTax {
  readonly taxType: TaxHead;
  /** Whole basis points (CGST of the 0.25% slab floors to 12); `ratePercent` is exact. */
  readonly rateBasisPoints: bigint;
  readonly ratePercent: string;
  readonly amount: Money;
}

/** A line after pricing: amounts in minor units, taxes from the tax engine. */
export interface PricedLine extends LineInput {
  readonly lineNo: number;
  /** Quantity times unit price, in the price's own terms (tax-inclusive when the price is). */
  readonly gross: Money;
  /** The line's own discount plus its share of bill-level discounts, in the price's terms. */
  readonly discountAmount: Money;
  readonly taxable: Money;
  readonly taxes: readonly LineTax[];
  readonly tax: Money;
  /** Taxable value plus every tax component. */
  readonly total: Money;
}

function invalid(lineId: string, field: string, reason: string) {
  return err(SalesErrors.LineInvalid({ lineId, field, reason }));
}

/** Structural checks every line passes before pricing, whatever document it belongs to. */
export function validateLine(line: LineInput, currency: string): Result<LineInput, DomainError> {
  if (!isUuid(line.id)) return invalid(line.id, 'id', 'must be a UUID');
  const description = line.description.trim();
  if (description.length === 0 || description.length > LINE_LIMITS.maxDescription) {
    return invalid(line.id, 'description', 'must be 1-500 characters');
  }
  if (!line.quantity.isPositive() || line.quantity.scaled > LINE_LIMITS.maxQuantityScaled) {
    return invalid(line.id, 'quantity', 'must be greater than zero');
  }
  if (!isUnitCode(line.quantity.unit)) return invalid(line.id, 'unit', 'unknown unit');
  if (line.unitPrice.currency.code !== currency) {
    return err(SalesErrors.CurrencyMismatch({ lineId: line.id, currency: line.unitPrice.currency.code }));
  }
  if (line.unitPrice.isNegative()) return invalid(line.id, 'unitPrice', 'cannot be negative');
  for (const [field, value] of [
    ['taxRateBasisPoints', line.taxRateBasisPoints],
    ['cessBasisPoints', line.cessBasisPoints],
  ] as const) {
    if (value < 0n || value > LINE_LIMITS.maxRateBasisPoints) {
      return invalid(line.id, field, 'must be between 0 and 100%');
    }
  }
  if (line.hsnSac !== null && !HSN_SAC.test(line.hsnSac)) {
    return invalid(line.id, 'hsnSac', 'must be 4 to 8 digits');
  }
  if (line.discount !== null) {
    const discount = validateDiscount(line.discount);
    if (!discount.ok) return discount;
  }
  return ok({ ...line, description });
}

/** Lines that move stock: they name a product or a variant (inventory skips services). */
export function isStockLine(line: Pick<LineInput, 'productId' | 'variantId'>): boolean {
  return line.variantId !== null || line.productId !== null;
}
