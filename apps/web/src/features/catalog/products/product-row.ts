import type { CategoryDto, ProductDto, ProductStatus, ProductType } from '@pravah/catalog';
import { minorUnitsRange, type MoneyValue } from '../shared/minor-units';

/** Stock across locations for the list's quick stock column (from the inventory module). */
export interface StockSummary {
  /** On hand in the product unit, as a decimal string ("12.5"). */
  readonly onHand: string;
  readonly isLow: boolean;
}

/** One row of the product list: plain data, so it crosses the server/client boundary. */
export interface ProductRow {
  readonly id: string;
  readonly name: string;
  readonly type: ProductType;
  readonly status: ProductStatus;
  readonly unit: string;
  /** SKU of the default variant. */
  readonly sku: string | null;
  readonly variantCount: number;
  /** Lowest and highest selling price of the active variants. */
  readonly price: { readonly min: MoneyValue; readonly max: MoneyValue } | null;
  readonly categoryId: string | null;
  readonly categoryPath: string | null;
  readonly tags: readonly string[];
  readonly isPublished: boolean;
  readonly isFeatured: boolean;
  readonly thumbnailUrl: string | null;
  readonly updatedAt: string;
  /** Default variant id: the stock column looks it up. */
  readonly defaultVariantId: string | null;
  readonly stock: StockSummary | null;
}

export const CATEGORY_TRAIL_SEPARATOR = ' › ';

/** "Food › Tea › Green" for every category, from the flat list ordered by path. */
export function categoryTrails(categories: readonly CategoryDto[]): Map<string, string> {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const trails = new Map<string, string>();
  for (const category of categories) {
    const names = category.path
      .split('/')
      .map((id) => byId.get(id)?.name)
      .filter((name): name is string => name !== undefined);
    trails.set(category.id, names.join(CATEGORY_TRAIL_SEPARATOR));
  }
  return trails;
}

export function toProductRow(
  product: ProductDto,
  options: {
    readonly trails: ReadonlyMap<string, string>;
    readonly thumbnailUrl: string | null;
    readonly stock?: StockSummary | null | undefined;
  },
): ProductRow {
  const active = product.variants.filter((variant) => variant.isActive);
  const defaultVariant = active.find((variant) => variant.isDefault) ?? active[0];
  const currency = defaultVariant?.pricing.currency ?? 'INR';
  const range = minorUnitsRange(
    active
      .filter((variant) => variant.pricing.currency === currency)
      .map((variant) => variant.pricing.selling.amount),
  );
  return {
    id: product.id,
    name: product.name,
    type: product.type,
    status: product.status,
    unit: product.unit,
    sku: defaultVariant?.sku ?? null,
    variantCount: active.length,
    price:
      range === null
        ? null
        : {
            min: { amount: range.min, currency },
            max: { amount: range.max, currency },
          },
    categoryId: product.categoryId,
    categoryPath:
      product.categoryId === null ? null : (options.trails.get(product.categoryId) ?? null),
    tags: product.tags,
    isPublished: product.isPublished,
    isFeatured: product.isFeatured,
    thumbnailUrl: options.thumbnailUrl,
    updatedAt: product.updatedAt,
    defaultVariantId: defaultVariant?.id ?? null,
    stock: options.stock ?? null,
  };
}
