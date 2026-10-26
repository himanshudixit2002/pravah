import { type Money, type OrganizationId } from '@pravah/kernel';
import { type FileId, type ProductId } from './types';

export interface PublishedVariant {
  readonly id: string;
  readonly name: string | null;
  readonly options: Readonly<Record<string, string>>;
  readonly price: Money;
  readonly mrp: Money | null;
  readonly isDefault: boolean;
}

/**
 * What the catalog says about a product, read through `PublishedProductSource` when a catalog
 * event arrives. `isPublished` false (or `null` from the source) removes the public copy.
 */
export interface PublishedProductSnapshot {
  readonly productId: ProductId;
  readonly organizationId: OrganizationId;
  readonly isPublished: boolean;
  readonly isFeatured: boolean;
  readonly slug: string;
  readonly name: string;
  readonly description: string | null;
  readonly productType: 'product' | 'service';
  readonly unit: string;
  readonly tags: readonly string[];
  /** Platform taxonomy key of the product's category, when the category maps to one. */
  readonly categoryKey: string | null;
  readonly primaryImageFileId: FileId | null;
  readonly imageFileIds: readonly FileId[];
  readonly collectionIds: readonly string[];
  /** Active variants only; at least one for a published product. */
  readonly variants: readonly PublishedVariant[];
  readonly publishedAt: Date;
}

/** The public read model of one published product (`public_products`). Public fields only. */
export interface PublicProduct {
  readonly productId: ProductId;
  readonly organizationId: OrganizationId;
  readonly slug: string;
  readonly name: string;
  readonly description: string | null;
  readonly productType: 'product' | 'service';
  readonly unit: string;
  /** Lowest selling price over the active variants ("from ₹120"). */
  readonly price: Money;
  /** MRP of the variant that sets the price, for the strike-through. */
  readonly mrp: Money | null;
  readonly primaryImageFileId: FileId | null;
  readonly imageFileIds: readonly FileId[];
  readonly categoryKey: string | null;
  readonly isFeatured: boolean;
  readonly collectionIds: readonly string[];
  readonly tags: readonly string[];
  readonly variants: readonly PublishedVariant[];
  readonly ratingAverage: number;
  readonly ratingCount: number;
  readonly publishedAt: Date;
  /** When the public copy last changed (sitemap `lastmod`). */
  readonly updatedAt: Date;
}

/** Variant that sets the displayed price: the cheapest, the default one on a tie. */
export function priceVariant(variants: readonly PublishedVariant[]): PublishedVariant | null {
  let best: PublishedVariant | null = null;
  for (const variant of variants) {
    if (best === null) {
      best = variant;
      continue;
    }
    const cmp = variant.price.compare(best.price);
    if (cmp < 0 || (cmp === 0 && variant.isDefault && !best.isDefault)) best = variant;
  }
  return best;
}

/**
 * Builds the public copy; `null` when the snapshot must not be public (unpublished or without a
 * sellable variant). Ratings are kept from the previous copy: reviews events own them.
 */
export function toPublicProduct(
  snapshot: PublishedProductSnapshot,
  rating: { readonly average: number; readonly count: number },
  updatedAt: Date,
): PublicProduct | null {
  if (!snapshot.isPublished) return null;
  const cheapest = priceVariant(snapshot.variants);
  if (cheapest === null) return null;
  return {
    productId: snapshot.productId,
    organizationId: snapshot.organizationId,
    slug: snapshot.slug,
    name: snapshot.name,
    description: snapshot.description,
    productType: snapshot.productType,
    unit: snapshot.unit,
    price: cheapest.price,
    mrp: cheapest.mrp,
    primaryImageFileId: snapshot.primaryImageFileId,
    imageFileIds: [...snapshot.imageFileIds],
    categoryKey: snapshot.categoryKey,
    isFeatured: snapshot.isFeatured,
    collectionIds: [...snapshot.collectionIds],
    tags: [...snapshot.tags],
    variants: [...snapshot.variants],
    ratingAverage: rating.average,
    ratingCount: rating.count,
    publishedAt: snapshot.publishedAt,
    updatedAt,
  };
}
