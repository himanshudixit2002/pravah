import { type Money } from '@pravah/kernel';
import { type CategoryProps } from '../domain/category';
import { type Collection } from '../domain/collection';
import { type ProductMediaProps } from '../domain/media';
import { type ProductSearchHit } from '../domain/ports';
import { type Pricing } from '../domain/pricing';
import { type Product } from '../domain/product';
import { type ProductSnapshot } from '../domain/product-snapshot';
import { type VariantProps } from '../domain/variant';
import { type CategoryDto } from '../contracts/category';
import { type CollectionDto } from '../contracts/collection';
import {
  type MediaDto,
  type PricingDto,
  type ProductDto,
  type ProductSearchHitDto,
  type ProductSnapshotDto,
  type VariantDto,
} from '../contracts/product';
import { type MoneyDto } from '../contracts/schemas';

export function toMoneyDto(money: Money): MoneyDto {
  return money.toJSON();
}

const iso = (date: Date): string => date.toISOString();
const isoOrNull = (date: Date | null): string | null => (date === null ? null : date.toISOString());

export function toPricingDto(pricing: Pricing): PricingDto {
  return {
    currency: pricing.currency,
    mrp: pricing.mrp === null ? null : toMoneyDto(pricing.mrp),
    selling: toMoneyDto(pricing.selling),
    cost: pricing.cost === null ? null : toMoneyDto(pricing.cost),
    wholesaleTiers: pricing.wholesaleTiers.map((t) => ({
      minQuantity: t.minQuantity,
      price: toMoneyDto(t.price),
    })),
  };
}

export function toVariantDto(variant: VariantProps): VariantDto {
  return {
    id: variant.id,
    name: variant.name,
    options: { ...variant.options },
    sku: variant.sku,
    barcode: variant.barcode,
    pricing: toPricingDto(variant.pricing),
    isDefault: variant.isDefault,
    isActive: variant.isActive,
    trackInventory: variant.trackInventory,
    reorderLevel: variant.reorderLevel === null ? null : variant.reorderLevel.toDecimalString(),
    version: variant.version,
    createdAt: iso(variant.createdAt),
    updatedAt: iso(variant.updatedAt),
  };
}

export function toMediaDto(media: ProductMediaProps): MediaDto {
  return {
    id: media.id,
    fileId: media.fileId,
    kind: media.kind,
    sortOrder: media.sortOrder,
    altText: media.altText,
    isPrimary: media.isPrimary,
  };
}

export function toProductDto(product: Product): ProductDto {
  const p = product.snapshot();
  return {
    id: p.id,
    organizationId: p.organizationId,
    type: p.type,
    name: p.name,
    slug: p.slug,
    description: p.description,
    status: p.status,
    categoryId: p.categoryId,
    tags: [...p.tags],
    tax: { ...p.tax },
    unit: p.unit,
    attributes: { ...p.attributes },
    hasVariants: p.hasVariants,
    optionAxes: p.optionAxes.map((axis) => ({ name: axis.name, values: [...axis.values] })),
    isPublished: p.isPublished,
    isFeatured: p.isFeatured,
    publishedAt: isoOrNull(p.publishedAt),
    primaryImageFileId: p.primaryImageFileId,
    variants: p.variants.map(toVariantDto),
    media: p.media.map(toMediaDto),
    version: p.version,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
    deletedAt: isoOrNull(p.deletedAt),
  };
}

export function toCategoryDto(category: CategoryProps): CategoryDto {
  return {
    id: category.id,
    organizationId: category.organizationId,
    parentId: category.parentId,
    name: category.name,
    slug: category.slug,
    path: category.path,
    depth: category.depth,
    sortOrder: category.sortOrder,
    imageFileId: category.imageFileId,
    platformCategoryKey: category.platformCategoryKey,
    version: category.version,
    createdAt: iso(category.createdAt),
    updatedAt: iso(category.updatedAt),
  };
}

export function toCollectionDto(collection: Collection, now: Date): CollectionDto {
  const c = collection.snapshot();
  return {
    id: c.id,
    organizationId: c.organizationId,
    name: c.name,
    slug: c.slug,
    description: c.description,
    visibleFrom: isoOrNull(c.visibleFrom),
    visibleUntil: isoOrNull(c.visibleUntil),
    isVisible: collection.isVisibleAt(now),
    sortOrder: c.sortOrder,
    isFeatured: c.isFeatured,
    coverFileId: c.coverFileId,
    productIds: [...c.productIds],
    version: c.version,
    createdAt: iso(c.createdAt),
    updatedAt: iso(c.updatedAt),
    deletedAt: isoOrNull(c.deletedAt),
  };
}

export function toSnapshotDto(snapshot: ProductSnapshot): ProductSnapshotDto {
  const s = snapshot.props;
  return {
    productId: s.productId,
    variantId: s.variantId,
    type: s.type,
    name: s.name,
    variantName: s.variantName,
    displayName: snapshot.displayName,
    sku: s.sku,
    barcode: s.barcode,
    hsnSac: s.hsnSac,
    unit: s.unit,
    taxRateBasisPoints: s.taxRateBasisPoints,
    cessBasisPoints: s.cessBasisPoints,
    isTaxInclusive: s.isTaxInclusive,
    sellingPrice: toMoneyDto(s.sellingPrice),
    mrp: s.mrp === null ? null : toMoneyDto(s.mrp),
    costPrice: s.costPrice === null ? null : toMoneyDto(s.costPrice),
    wholesaleTiers: s.wholesaleTiers.map((t) => ({
      minQuantity: t.minQuantity,
      price: toMoneyDto(t.price),
    })),
    categoryId: s.categoryId,
    categoryPath: s.categoryPath,
  };
}

export function toSearchHitDto(hit: ProductSearchHit): ProductSearchHitDto {
  return {
    productId: hit.productId,
    variantId: hit.variantId,
    name: hit.name,
    variantName: hit.variantName,
    sku: hit.sku,
    barcode: hit.barcode,
    unit: hit.unit,
    sellingPrice: toMoneyDto(hit.sellingPrice),
    primaryImageFileId: hit.primaryImageFileId,
    score: hit.score,
  };
}
