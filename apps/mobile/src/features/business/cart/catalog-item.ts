import { type ProductSnapshotDto } from '@pravah/catalog';
import { Money, isUnitCode } from '@pravah/kernel';
import { type CartItem } from './cart';

/**
 * A catalog snapshot as a bill line: the frozen price and tax facts the sales module copies onto
 * the invoice (later catalog edits never change a bill already on the counter).
 */
export function cartItemFromSnapshot(snapshot: ProductSnapshotDto): CartItem {
  return {
    productId: snapshot.productId,
    variantId: snapshot.variantId,
    name: snapshot.displayName,
    sku: snapshot.sku,
    hsnSac: snapshot.hsnSac,
    unit: isUnitCode(snapshot.unit) ? snapshot.unit : 'pcs',
    unitPrice: Money.fromJSON(snapshot.sellingPrice),
    taxRateBasisPoints: snapshot.taxRateBasisPoints,
    cessBasisPoints: snapshot.cessBasisPoints,
    priceIncludesTax: snapshot.isTaxInclusive,
  };
}

export interface ManualItemInput {
  readonly name: string;
  readonly unitPrice: Money;
  readonly taxRateBasisPoints: number;
  readonly priceIncludesTax: boolean;
}

/** A typed item that is not in the catalog (a service, a one-off product). */
export function manualCartItem(input: ManualItemInput): CartItem {
  return {
    productId: null,
    variantId: null,
    name: input.name.trim(),
    sku: null,
    hsnSac: null,
    unit: 'pcs',
    unitPrice: input.unitPrice,
    taxRateBasisPoints: input.taxRateBasisPoints,
    cessBasisPoints: 0,
    priceIncludesTax: input.priceIncludesTax,
  };
}

/** The GST slabs a counter picks from for a manual item, in basis points. */
export const GST_SLABS = [0, 500, 1200, 1800, 2800] as const;
