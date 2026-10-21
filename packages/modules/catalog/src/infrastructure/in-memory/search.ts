import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type InMemoryCatalogDatabase } from './database';
import { categoryNamePath } from '../../domain/category';
import {
  type BarcodeLookup,
  type ProductSearch,
  type ProductSearchHit,
  type ProductSearchOptions,
} from '../../domain/ports';
import { Product, type ProductProps } from '../../domain/product';
import { type ProductSnapshot } from '../../domain/product-snapshot';
import { normalizeSku, type VariantProps } from '../../domain/variant';
import { SIMILARITY_THRESHOLD, SUBSTRING_SCORE, trigramSimilarity } from '../trigram';

function scoreOf(product: ProductProps, variant: VariantProps, query: string): number {
  const q = query.toLowerCase();
  const fields = [product.name, variant.name ?? '', variant.sku ?? '', variant.barcode ?? ''].map(
    (f) => f.toLowerCase(),
  );
  if (fields.some((f) => f.length > 0 && f === q)) return 1;
  let best = 0;
  for (const field of fields) {
    if (field.length === 0) continue;
    if (field.startsWith(q)) best = Math.max(best, 0.9);
    else if (field.includes(q)) best = Math.max(best, SUBSTRING_SCORE);
    const similarity = trigramSimilarity(field, q);
    if (similarity >= SIMILARITY_THRESHOLD) best = Math.max(best, Math.min(similarity, 0.89));
  }
  return best;
}

/** `ProductSearch` and `BarcodeLookup` over the shared store; ranking mirrors the SQL function. */
export class InMemoryProductSearch implements ProductSearch, BarcodeLookup {
  constructor(private readonly db: InMemoryCatalogDatabase) {}

  search(
    organizationId: OrganizationId,
    query: string,
    options: ProductSearchOptions,
  ): AsyncResult<ProductSearchHit[]> {
    const trimmed = query.trim();
    if (trimmed.length === 0) return Promise.resolve(ok([]));
    const hits: ProductSearchHit[] = [];
    for (const product of this.db.productsOf(organizationId)) {
      if (product.status === 'archived') continue;
      if (product.status === 'draft' && options.includeDraft !== true) continue;
      for (const variant of product.variants) {
        if (!variant.isActive) continue;
        const score = scoreOf(product, variant, trimmed);
        if (score === 0) continue;
        hits.push({
          productId: product.id,
          variantId: variant.id,
          name: product.name,
          variantName: variant.name,
          sku: variant.sku,
          barcode: variant.barcode,
          unit: product.unit,
          sellingPrice: variant.pricing.selling,
          primaryImageFileId: product.primaryImageFileId,
          score,
        });
      }
    }
    hits.sort(
      (a, b) =>
        b.score - a.score || a.name.localeCompare(b.name) || (a.variantId < b.variantId ? -1 : 1),
    );
    return Promise.resolve(ok(hits.slice(0, options.limit)));
  }

  lookup(organizationId: OrganizationId, code: string): AsyncResult<ProductSnapshot | null> {
    const barcode = code.trim();
    const sku = normalizeSku(code);
    if (barcode.length === 0) return Promise.resolve(ok(null));
    const byId = new Map(this.db.categoriesOf(organizationId).map((c) => [c.id as string, c]));
    for (const props of this.db.productsOf(organizationId)) {
      if (props.status !== 'active') continue;
      const variant = props.variants.find(
        (v) => v.isActive && (v.barcode === barcode || (sku !== null && v.sku === sku)),
      );
      if (variant === undefined) continue;
      const snapshot = Product.rehydrate(props).snapshotFor(
        variant.id,
        categoryNamePath(props.categoryId, byId),
      );
      return Promise.resolve(ok(snapshot.ok ? snapshot.value : null));
    }
    return Promise.resolve(ok(null));
  }
}
