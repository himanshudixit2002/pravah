import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type ProductRepository } from '@pravah/catalog';
import { type ProductCatalog, type ProductFacts } from '../domain/ports';
import { type VariantId } from '../domain/types';

/**
 * `ProductCatalog` over the catalog module's own repository (its `snapshots`, the facts sales and
 * purchasing freeze onto lines). For in-memory compositions that also run the catalog module; the
 * Supabase composition reads the same facts through `purchasing_product_snapshots`.
 */
export class CatalogProductCatalog implements ProductCatalog {
  constructor(private readonly products: Pick<ProductRepository, 'snapshots'>) {}

  async snapshots(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<readonly ProductFacts[]> {
    const found = await this.products.snapshots(organizationId, variantIds);
    if (!found.ok) return found;
    return ok(
      found.value.map((s) => ({
        productId: s.productId,
        variantId: s.variantId,
        type: s.props.type,
        name: s.displayName,
        sku: s.props.sku,
        hsnSac: s.props.hsnSac,
        unit: s.props.unit,
        taxRateBasisPoints: s.props.taxRateBasisPoints,
        cessBasisPoints: s.props.cessBasisPoints,
        costPrice: s.props.costPrice,
      })),
    );
  }
}
