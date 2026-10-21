import { type Money, type UnitCode } from '@pravah/kernel';
import { type PriceTier } from './pricing';
import { type CategoryId, type ProductId, type ProductType, type VariantId } from './types';

export interface ProductSnapshotProps {
  readonly productId: ProductId;
  readonly variantId: VariantId;
  readonly type: ProductType;
  readonly name: string;
  readonly variantName: string | null;
  readonly sku: string | null;
  readonly barcode: string | null;
  readonly hsnSac: string | null;
  readonly unit: UnitCode;
  readonly taxRateBasisPoints: number;
  readonly cessBasisPoints: number;
  readonly isTaxInclusive: boolean;
  readonly sellingPrice: Money;
  readonly mrp: Money | null;
  readonly costPrice: Money | null;
  readonly wholesaleTiers: readonly PriceTier[];
  readonly categoryId: CategoryId | null;
  /** Human-readable category trail, "Food > Snacks", frozen at the time of the snapshot. */
  readonly categoryPath: string | null;
}

/**
 * The product facts sales, purchasing and orders copy onto a document line so later catalog edits
 * never rewrite history. Deeply frozen: a snapshot is a value, not a view of the product.
 */
export class ProductSnapshot {
  private constructor(readonly props: ProductSnapshotProps) {
    Object.freeze(this.props.wholesaleTiers);
    Object.freeze(this.props);
    Object.freeze(this);
  }

  static of(props: ProductSnapshotProps): ProductSnapshot {
    return new ProductSnapshot({
      ...props,
      wholesaleTiers: props.wholesaleTiers.map((t) => Object.freeze({ ...t })),
    });
  }

  get productId(): ProductId {
    return this.props.productId;
  }

  get variantId(): VariantId {
    return this.props.variantId;
  }

  /** "Masala Chai" or "T-shirt (M / Red)". */
  get displayName(): string {
    return this.props.variantName === null
      ? this.props.name
      : `${this.props.name} (${this.props.variantName})`;
  }

  equals(other: ProductSnapshot): boolean {
    return JSON.stringify(this.toJSON()) === JSON.stringify(other.toJSON());
  }

  toJSON(): Record<string, unknown> {
    const p = this.props;
    return {
      productId: p.productId,
      variantId: p.variantId,
      type: p.type,
      name: p.name,
      variantName: p.variantName,
      sku: p.sku,
      barcode: p.barcode,
      hsnSac: p.hsnSac,
      unit: p.unit,
      taxRateBasisPoints: p.taxRateBasisPoints,
      cessBasisPoints: p.cessBasisPoints,
      isTaxInclusive: p.isTaxInclusive,
      sellingPrice: p.sellingPrice.toJSON(),
      mrp: p.mrp?.toJSON() ?? null,
      costPrice: p.costPrice?.toJSON() ?? null,
      wholesaleTiers: p.wholesaleTiers.map((t) => ({
        minQuantity: t.minQuantity,
        price: t.price.toJSON(),
      })),
      categoryId: p.categoryId,
      categoryPath: p.categoryPath,
    };
  }
}
