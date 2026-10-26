import { type ProductProps, type ProductRepository, type VariantProps } from '@pravah/catalog';
import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type VariantCatalog } from '../domain/ports';
import { type VariantFacts } from '../domain/read-models';
import { type ProductId, type VariantId } from '../domain/types';

/** Facts registered by hand: unit tests and other modules' tests that do not need a catalog. */
export class InMemoryVariantCatalog implements VariantCatalog {
  private readonly variants = new Map<VariantId, VariantFacts>();

  register(facts: VariantFacts): VariantFacts {
    this.variants.set(facts.variantId, facts);
    return facts;
  }

  /** Changes catalog facts later (a new reorder level, tracking switched off...). */
  update(variantId: VariantId, patch: Partial<Omit<VariantFacts, 'variantId'>>): void {
    const current = this.variants.get(variantId);
    if (current === undefined) throw new Error(`unknown variant ${variantId}`);
    this.variants.set(variantId, { ...current, ...patch });
  }

  findVariants(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<VariantFacts[]> {
    const wanted = new Set(variantIds);
    return Promise.resolve(
      ok(
        [...this.variants.values()].filter(
          (f) => f.organizationId === organizationId && wanted.has(f.variantId),
        ),
      ),
    );
  }

  defaultVariantOf(
    organizationId: OrganizationId,
    productId: ProductId,
  ): AsyncResult<VariantFacts | null> {
    const candidates = [...this.variants.values()].filter(
      (f) => f.organizationId === organizationId && f.productId === productId && f.isActive,
    );
    return Promise.resolve(ok(candidates.find((f) => f.isDefault) ?? candidates[0] ?? null));
  }
}

/**
 * Reads variant facts through the catalog module's public `ProductRepository` (in-memory or
 * Supabase), so demos and cross-module tests share one product list. The catalog only snapshots
 * live variants, so a retired variant resolves here only through its product (`defaultVariantOf`
 * never returns one); the SQL functions read retired variants directly.
 */
export class CatalogVariantCatalog implements VariantCatalog {
  constructor(private readonly products: ProductRepository) {}

  async findVariants(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<VariantFacts[]> {
    if (variantIds.length === 0) return ok([]);
    const snapshots = await this.products.snapshots(organizationId, variantIds);
    if (!snapshots.ok) return snapshots;
    const productIds = [...new Set(snapshots.value.map((s) => s.productId))];
    const products = await this.products.findByIds(organizationId, productIds);
    if (!products.ok) return products;
    const out: VariantFacts[] = [];
    for (const product of products.value) {
      const props = product.snapshot();
      for (const variant of props.variants) {
        if (variantIds.includes(variant.id)) out.push(this.facts(organizationId, props, variant));
      }
    }
    return ok(out);
  }

  async defaultVariantOf(
    organizationId: OrganizationId,
    productId: ProductId,
  ): AsyncResult<VariantFacts | null> {
    const product = await this.products.findById(organizationId, productId);
    if (!product.ok) return product;
    if (product.value === null) return ok(null);
    const variant = product.value.defaultVariant;
    if (variant === null)
      return err(CommonErrors.NotFound({ productId, reason: 'no default variant' }));
    return ok(this.facts(organizationId, product.value.snapshot(), variant));
  }

  private facts(
    organizationId: OrganizationId,
    product: ProductProps,
    variant: VariantProps,
  ): VariantFacts {
    return {
      organizationId,
      variantId: variant.id,
      productId: product.id,
      productName: product.name,
      variantName: variant.name,
      sku: variant.sku,
      barcode: variant.barcode,
      unit: product.unit,
      tracked: product.type === 'product' && variant.trackInventory,
      isDefault: variant.isDefault,
      isActive: variant.isActive,
      reorderLevel: variant.reorderLevel?.scaled ?? null,
      costPrice: variant.pricing.cost?.amount ?? null,
      currency: variant.pricing.selling.currency.code,
      isPublished: product.isPublished && product.status === 'active',
    };
  }
}
