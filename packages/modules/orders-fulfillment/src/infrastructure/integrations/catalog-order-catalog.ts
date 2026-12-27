import { type ProductRepository, type ProductSnapshot } from '@pravah/catalog';
import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type CatalogItem } from '../../domain/order-draft';
import { type OrderCatalog } from '../../domain/ports';
import { type LineSnapshot } from '../../domain/pricing';
import { type VariantId } from '../../domain/types';

/** The catalog's snapshot without its cost price (customers never see costs). */
export function toLineSnapshot(snapshot: ProductSnapshot): LineSnapshot {
  const p = snapshot.props;
  return {
    productId: p.productId,
    variantId: p.variantId,
    name: p.name,
    variantName: p.variantName,
    sku: p.sku,
    hsnSac: p.hsnSac,
    unit: p.unit,
    taxRateBasisPoints: p.taxRateBasisPoints,
    cessBasisPoints: p.cessBasisPoints,
    isTaxInclusive: p.isTaxInclusive,
    sellingPrice: p.sellingPrice,
    mrp: p.mrp,
    wholesaleTiers: p.wholesaleTiers.map((t) => ({ minQuantity: t.minQuantity, price: t.price })),
    categoryId: p.categoryId,
    categoryPath: p.categoryPath,
  };
}

/**
 * `OrderCatalog` over the catalog module's `ProductRepository` (the in-memory composition shares
 * one with `createInMemoryCatalog`): an item is orderable when its product is active and published
 * to the marketplace and the variant is not retired; stock is tracked for goods that track it.
 * Production uses `SupabaseOrderCatalog` (`orders_storefront_items`), which applies the same rule.
 */
export class CatalogOrderCatalog implements OrderCatalog {
  constructor(private readonly products: ProductRepository) {}

  async items(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<CatalogItem[]> {
    const snapshots = await this.products.snapshots(organizationId, variantIds);
    if (!snapshots.ok) return snapshots;
    const productIds = [...new Set(snapshots.value.map((s) => s.productId))];
    const products = await this.products.findByIds(organizationId, productIds);
    if (!products.ok) return products;
    const byId = new Map(products.value.map((p) => [p.id as string, p.snapshot()]));
    return ok(
      snapshots.value.map((snapshot) => {
        const product = byId.get(snapshot.productId);
        const variant = product?.variants.find((v) => v.id === snapshot.variantId);
        const available =
          product?.status === 'active' &&
          product.isPublished &&
          product.deletedAt === null &&
          variant?.isActive === true;
        return {
          snapshot: toLineSnapshot(snapshot),
          available,
          tracked: product?.type === 'product' && variant?.trackInventory === true,
        };
      }),
    );
  }
}
