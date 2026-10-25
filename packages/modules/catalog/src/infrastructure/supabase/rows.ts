import { Money, Quantity, UNIT_CODES, asId } from '@pravah/kernel';
import { z } from 'zod';
import { type BulkEditPatch } from '../../domain/bulk-edit';
import { Category, type CategoryProps } from '../../domain/category';
import { Collection, type CollectionProps } from '../../domain/collection';
import { type ImportProductGroup } from '../../domain/import-spec';
import { type ProductFilter, type ProductSearchHit } from '../../domain/ports';
import { type Pricing } from '../../domain/pricing';
import { Product, type ProductProps } from '../../domain/product';
import { ProductSnapshot } from '../../domain/product-snapshot';
import { MEDIA_KINDS, PRODUCT_STATUSES, PRODUCT_TYPES } from '../../domain/types';
import { orderVariants, type VariantProps } from '../../domain/variant';

/*
 * Row schemas for every table and SQL function this context reads. Table rows are snake_case as
 * PostgREST returns them (products embed `product_variants` and `product_media`, collections embed
 * `product_collection_items`); SQL functions that compute results (snapshots, search hits, import
 * results, bulk outcomes) return camelCase objects that already match the domain vocabulary.
 */

const Timestamp = z.string().min(1);
const MinorUnits = z.number().int();
const Options = z.record(z.string(), z.string());

export const OptionAxisRowSchema = z.object({ name: z.string(), values: z.array(z.string()) });
export const PriceTierRowSchema = z.object({
  minQty: z.number().int().positive(),
  priceMinor: MinorUnits,
});

export const VariantRowSchema = z.object({
  id: z.uuid(),
  product_id: z.uuid(),
  organization_id: z.uuid(),
  name: z.string().nullable(),
  options: Options,
  sku: z.string().nullable(),
  barcode: z.string().nullable(),
  mrp_minor: MinorUnits.nullable(),
  selling_minor: MinorUnits,
  cost_minor: MinorUnits.nullable(),
  wholesale_tiers: z.array(PriceTierRowSchema),
  currency: z.string().length(3),
  is_default: z.boolean(),
  is_active: z.boolean(),
  track_inventory: z.boolean(),
  reorder_level_scaled: z.number().int().nullable(),
  version: z.number().int().positive(),
  created_at: Timestamp,
  updated_at: Timestamp,
});
export type VariantRow = z.infer<typeof VariantRowSchema>;

export const MediaRowSchema = z.object({
  id: z.uuid(),
  product_id: z.uuid(),
  organization_id: z.uuid(),
  file_id: z.uuid(),
  kind: z.enum(MEDIA_KINDS),
  sort_order: z.number().int(),
  alt_text: z.string().nullable(),
  is_primary: z.boolean(),
});
export type MediaRow = z.infer<typeof MediaRowSchema>;

export const ProductRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  type: z.enum(PRODUCT_TYPES),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  status: z.enum(PRODUCT_STATUSES),
  category_id: z.uuid().nullable(),
  tags: z.array(z.string()),
  hsn_sac: z.string().nullable(),
  tax_rate_bp: z.number().int(),
  cess_bp: z.number().int(),
  is_tax_inclusive: z.boolean(),
  unit: z.enum(UNIT_CODES),
  has_variants: z.boolean(),
  option_axes: z.array(OptionAxisRowSchema),
  attributes: z.record(z.string(), z.string()),
  is_published: z.boolean(),
  is_featured: z.boolean(),
  published_at: Timestamp.nullable(),
  primary_image_file_id: z.uuid().nullable(),
  version: z.number().int().positive(),
  created_at: Timestamp,
  updated_at: Timestamp,
  created_by: z.uuid().nullable(),
  updated_by: z.uuid().nullable(),
  deleted_at: Timestamp.nullable(),
  product_variants: z.array(VariantRowSchema),
  product_media: z.array(MediaRowSchema),
});
export type ProductRow = z.infer<typeof ProductRowSchema>;

/** The PostgREST select that yields a `ProductRow`. */
export const PRODUCT_SELECT = '*, product_variants(*), product_media(*)';

export const CategoryRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  parent_id: z.uuid().nullable(),
  name: z.string(),
  slug: z.string(),
  path: z.string(),
  depth: z.number().int().positive(),
  sort_order: z.number().int(),
  image_file_id: z.uuid().nullable(),
  platform_category_key: z.string().nullable(),
  version: z.number().int().positive(),
  created_at: Timestamp,
  updated_at: Timestamp,
  created_by: z.uuid().nullable(),
  updated_by: z.uuid().nullable(),
  deleted_at: Timestamp.nullable(),
});
export type CategoryRow = z.infer<typeof CategoryRowSchema>;

export const CollectionItemRowSchema = z.object({
  product_id: z.uuid(),
  sort_order: z.number().int(),
});

export const CollectionRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  visible_from: Timestamp.nullable(),
  visible_until: Timestamp.nullable(),
  sort_order: z.number().int(),
  is_featured: z.boolean(),
  cover_file_id: z.uuid().nullable(),
  version: z.number().int().positive(),
  created_at: Timestamp,
  updated_at: Timestamp,
  created_by: z.uuid().nullable(),
  updated_by: z.uuid().nullable(),
  deleted_at: Timestamp.nullable(),
  product_collection_items: z.array(CollectionItemRowSchema),
});
export type CollectionRow = z.infer<typeof CollectionRowSchema>;

export const COLLECTION_SELECT = '*, product_collection_items(product_id, sort_order)';

export const SnapshotRowSchema = z.object({
  productId: z.uuid(),
  variantId: z.uuid(),
  type: z.enum(PRODUCT_TYPES),
  name: z.string(),
  variantName: z.string().nullable(),
  sku: z.string().nullable(),
  barcode: z.string().nullable(),
  hsnSac: z.string().nullable(),
  unit: z.enum(UNIT_CODES),
  taxRateBasisPoints: z.number().int(),
  cessBasisPoints: z.number().int(),
  isTaxInclusive: z.boolean(),
  currency: z.string().length(3),
  sellingMinor: MinorUnits,
  mrpMinor: MinorUnits.nullable(),
  costMinor: MinorUnits.nullable(),
  wholesaleTiers: z.array(PriceTierRowSchema),
  categoryId: z.uuid().nullable(),
  categoryPath: z.string().nullable(),
});
export type SnapshotRow = z.infer<typeof SnapshotRowSchema>;

export const SearchHitRowSchema = z.object({
  productId: z.uuid(),
  variantId: z.uuid(),
  name: z.string(),
  variantName: z.string().nullable(),
  sku: z.string().nullable(),
  barcode: z.string().nullable(),
  unit: z.enum(UNIT_CODES),
  currency: z.string().length(3),
  sellingMinor: MinorUnits,
  primaryImageFileId: z.uuid().nullable(),
  score: z.number(),
});

export const ImportResultRowSchema = z.object({
  rowNumber: z.number().int().positive(),
  sku: z.string().nullable(),
  action: z.enum(['create', 'update', 'error']),
  productId: z.uuid().nullable(),
  variantId: z.uuid().nullable(),
  issues: z.array(
    z.object({
      rowNumber: z.number().int().positive(),
      column: z.string().nullable(),
      code: z.string(),
      message: z.string(),
    }),
  ),
});

export const BulkOutcomeRowSchema = z.object({
  productId: z.uuid(),
  status: z.enum(['updated', 'skipped']),
  reason: z.string().nullable(),
});

export const CategoryRemovalRowSchema = z.object({
  deletedCategories: z.number().int().nonnegative(),
  reassignedProducts: z.number().int().nonnegative(),
});

export const CountRowSchema = z.coerce.number().int().nonnegative();

// ---------------------------------------------------------------------------
// Row -> domain
// ---------------------------------------------------------------------------

const date = (value: string): Date => new Date(value);
const dateOrNull = (value: string | null): Date | null => (value === null ? null : new Date(value));
const idOrNull = <B extends string>(value: string | null) =>
  value === null ? null : asId<B>(value);

function pricingOf(row: {
  currency: string;
  mrp_minor: number | null;
  selling_minor: number;
  cost_minor: number | null;
  wholesale_tiers: readonly { minQty: number; priceMinor: number }[];
}): Pricing {
  return {
    currency: row.currency,
    mrp: row.mrp_minor === null ? null : Money.of(row.mrp_minor, row.currency),
    selling: Money.of(row.selling_minor, row.currency),
    cost: row.cost_minor === null ? null : Money.of(row.cost_minor, row.currency),
    wholesaleTiers: row.wholesale_tiers.map((t) => ({
      minQuantity: t.minQty,
      price: Money.of(t.priceMinor, row.currency),
    })),
  };
}

export function toProductProps(row: ProductRow): ProductProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    type: row.type,
    name: row.name,
    slug: row.slug,
    description: row.description,
    status: row.status,
    categoryId: idOrNull(row.category_id),
    tags: row.tags,
    tax: {
      hsnSac: row.hsn_sac,
      taxRateBasisPoints: row.tax_rate_bp,
      cessBasisPoints: row.cess_bp,
      isTaxInclusive: row.is_tax_inclusive,
    },
    unit: row.unit,
    attributes: row.attributes,
    hasVariants: row.has_variants,
    optionAxes: row.option_axes,
    isPublished: row.is_published,
    isFeatured: row.is_featured,
    publishedAt: dateOrNull(row.published_at),
    primaryImageFileId: idOrNull(row.primary_image_file_id),
    // canonical order (axes, then creation and id), as the in-memory adapter returns it
    variants: orderVariants(
      row.product_variants.map((v): VariantProps => ({
        id: asId(v.id),
        name: v.name,
        options: v.options,
        sku: v.sku,
        barcode: v.barcode,
        pricing: pricingOf(v),
        isDefault: v.is_default,
        isActive: v.is_active,
        trackInventory: v.track_inventory,
        reorderLevel:
          v.reorder_level_scaled === null
            ? null
            : Quantity.fromScaled(v.reorder_level_scaled, row.unit),
        version: v.version,
        createdAt: date(v.created_at),
        updatedAt: date(v.updated_at),
      })),
      row.option_axes,
    ),
    media: [...row.product_media]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((m) => ({
        id: asId(m.id),
        fileId: asId(m.file_id),
        kind: m.kind,
        sortOrder: m.sort_order,
        altText: m.alt_text,
        isPrimary: m.is_primary,
      })),
    version: row.version,
    createdAt: date(row.created_at),
    updatedAt: date(row.updated_at),
    createdBy: idOrNull(row.created_by),
    updatedBy: idOrNull(row.updated_by),
    deletedAt: dateOrNull(row.deleted_at),
  };
}

export function rowToProduct(row: ProductRow): Product {
  return Product.rehydrate(toProductProps(row));
}

export function toCategoryProps(row: CategoryRow): CategoryProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    parentId: idOrNull(row.parent_id),
    name: row.name,
    slug: row.slug,
    path: row.path,
    depth: row.depth,
    sortOrder: row.sort_order,
    imageFileId: idOrNull(row.image_file_id),
    platformCategoryKey: row.platform_category_key,
    version: row.version,
    createdAt: date(row.created_at),
    updatedAt: date(row.updated_at),
    createdBy: idOrNull(row.created_by),
    updatedBy: idOrNull(row.updated_by),
    deletedAt: dateOrNull(row.deleted_at),
  };
}

export function rowToCategory(row: CategoryRow): Category {
  return Category.rehydrate(toCategoryProps(row));
}

export function toCollectionProps(row: CollectionRow): CollectionProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    name: row.name,
    slug: row.slug,
    description: row.description,
    visibleFrom: dateOrNull(row.visible_from),
    visibleUntil: dateOrNull(row.visible_until),
    sortOrder: row.sort_order,
    isFeatured: row.is_featured,
    coverFileId: idOrNull(row.cover_file_id),
    productIds: [...row.product_collection_items]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((i) => asId(i.product_id)),
    version: row.version,
    createdAt: date(row.created_at),
    updatedAt: date(row.updated_at),
    createdBy: idOrNull(row.created_by),
    updatedBy: idOrNull(row.updated_by),
    deletedAt: dateOrNull(row.deleted_at),
  };
}

export function rowToCollection(row: CollectionRow): Collection {
  return Collection.rehydrate(toCollectionProps(row));
}

export function rowToSnapshot(row: SnapshotRow): ProductSnapshot {
  return ProductSnapshot.of({
    productId: asId(row.productId),
    variantId: asId(row.variantId),
    type: row.type,
    name: row.name,
    variantName: row.variantName,
    sku: row.sku,
    barcode: row.barcode,
    hsnSac: row.hsnSac,
    unit: row.unit,
    taxRateBasisPoints: row.taxRateBasisPoints,
    cessBasisPoints: row.cessBasisPoints,
    isTaxInclusive: row.isTaxInclusive,
    sellingPrice: Money.of(row.sellingMinor, row.currency),
    mrp: row.mrpMinor === null ? null : Money.of(row.mrpMinor, row.currency),
    costPrice: row.costMinor === null ? null : Money.of(row.costMinor, row.currency),
    wholesaleTiers: row.wholesaleTiers.map((t) => ({
      minQuantity: t.minQty,
      price: Money.of(t.priceMinor, row.currency),
    })),
    categoryId: idOrNull(row.categoryId),
    categoryPath: row.categoryPath,
  });
}

export function rowToSearchHit(row: z.infer<typeof SearchHitRowSchema>): ProductSearchHit {
  return {
    productId: asId(row.productId),
    variantId: asId(row.variantId),
    name: row.name,
    variantName: row.variantName,
    sku: row.sku,
    barcode: row.barcode,
    unit: row.unit,
    sellingPrice: Money.of(row.sellingMinor, row.currency),
    primaryImageFileId: idOrNull(row.primaryImageFileId),
    score: Math.min(Math.max(row.score, 0), 1),
  };
}

// ---------------------------------------------------------------------------
// Domain -> SQL function payloads
// ---------------------------------------------------------------------------

const minor = (money: Money | null): number | null =>
  money === null ? null : Number(money.amount);

function tiersJson(pricing: Pricing): { minQty: number; priceMinor: number }[] {
  return pricing.wholesaleTiers.map((t) => ({
    minQty: t.minQuantity,
    priceMinor: Number(t.price.amount),
  }));
}

/** The `p_product` argument of `catalog_save_product`: the whole aggregate, variants and media included. */
export function productToJson(product: Product): Record<string, unknown> {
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
    hsnSac: p.tax.hsnSac,
    taxRateBp: p.tax.taxRateBasisPoints,
    cessBp: p.tax.cessBasisPoints,
    isTaxInclusive: p.tax.isTaxInclusive,
    unit: p.unit,
    hasVariants: p.hasVariants,
    optionAxes: p.optionAxes.map((a) => ({ name: a.name, values: [...a.values] })),
    attributes: { ...p.attributes },
    isPublished: p.isPublished,
    isFeatured: p.isFeatured,
    publishedAt: p.publishedAt === null ? null : p.publishedAt.toISOString(),
    primaryImageFileId: p.primaryImageFileId,
    deletedAt: p.deletedAt === null ? null : p.deletedAt.toISOString(),
    variants: p.variants.map((v) => ({
      id: v.id,
      name: v.name,
      options: { ...v.options },
      sku: v.sku,
      barcode: v.barcode,
      currency: v.pricing.currency,
      mrpMinor: minor(v.pricing.mrp),
      sellingMinor: minor(v.pricing.selling),
      costMinor: minor(v.pricing.cost),
      wholesaleTiers: tiersJson(v.pricing),
      isDefault: v.isDefault,
      isActive: v.isActive,
      trackInventory: v.trackInventory,
      reorderLevelScaled: v.reorderLevel === null ? null : Number(v.reorderLevel.scaled),
    })),
    media: p.media.map((m) => ({
      id: m.id,
      fileId: m.fileId,
      kind: m.kind,
      sortOrder: m.sortOrder,
      altText: m.altText,
      isPrimary: m.isPrimary,
    })),
  };
}

/** The `p_collection` argument of `catalog_save_collection`. */
export function collectionToJson(collection: Collection): Record<string, unknown> {
  const c = collection.snapshot();
  return {
    id: c.id,
    organizationId: c.organizationId,
    name: c.name,
    slug: c.slug,
    description: c.description,
    visibleFrom: c.visibleFrom === null ? null : c.visibleFrom.toISOString(),
    visibleUntil: c.visibleUntil === null ? null : c.visibleUntil.toISOString(),
    sortOrder: c.sortOrder,
    isFeatured: c.isFeatured,
    coverFileId: c.coverFileId,
    deletedAt: c.deletedAt === null ? null : c.deletedAt.toISOString(),
    productIds: [...c.productIds],
  };
}

/** The `p_rows` argument of `catalog_import`: product groups with their variant rows. */
export function importGroupsToJson(
  groups: readonly ImportProductGroup[],
): Record<string, unknown>[] {
  return groups.map((g) => ({
    ref: g.ref,
    name: g.name,
    type: g.type,
    unit: g.unit,
    description: g.description,
    tags: [...g.tags],
    hsnSac: g.tax.hsnSac,
    taxRateBp: g.tax.taxRateBasisPoints,
    cessBp: g.tax.cessBasisPoints,
    isTaxInclusive: g.tax.isTaxInclusive,
    status: g.status,
    categoryId: g.categoryId,
    hasVariants: g.hasVariants,
    optionAxes: g.optionAxes.map((a) => ({ name: a.name, values: [...a.values] })),
    variants: g.variants.map((v) => ({
      rowNumber: v.rowNumber,
      sku: v.sku,
      barcode: v.barcode,
      name: v.name,
      options: { ...v.options },
      currency: v.pricing.currency,
      mrpMinor: minor(v.pricing.mrp),
      sellingMinor: minor(v.pricing.selling),
      costMinor: minor(v.pricing.cost),
      wholesaleTiers: tiersJson(v.pricing),
      trackInventory: v.trackInventory,
      reorderLevelScaled: v.reorderLevel === null ? null : Number(v.reorderLevel.scaled),
    })),
  }));
}

/** The `p_patch` argument of `catalog_bulk_edit`. */
export function bulkPatchToJson(patch: BulkEditPatch): Record<string, unknown> {
  return {
    price:
      patch.price === undefined
        ? null
        : {
            field: patch.price.field,
            percent: String(patch.price.percent),
            rounding: patch.price.rounding ?? 'none',
          },
    tax: patch.tax ?? null,
    categoryId: patch.categoryId,
    setCategory: patch.categoryId !== undefined,
    addTags: patch.addTags ?? [],
    removeTags: patch.removeTags ?? [],
    status: patch.status ?? null,
  };
}

/** The `p_filter` argument of `catalog_list_products`. */
export function filterToJson(filter: ProductFilter): Record<string, unknown> {
  return {
    status: filter.status ?? null,
    type: filter.type ?? null,
    categoryId: filter.categoryId ?? null,
    isPublished: filter.isPublished ?? null,
    isFeatured: filter.isFeatured ?? null,
    tag: filter.tag ?? null,
    text: filter.text ?? null,
    collectionId: filter.collectionId ?? null,
  };
}
