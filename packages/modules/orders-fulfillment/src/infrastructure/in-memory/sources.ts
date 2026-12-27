import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type CatalogItem } from '../../domain/order-draft';
import {
  type OrderCatalog,
  type StockAvailability,
  type StorefrontOrderingSource,
} from '../../domain/ports';
import { type StorefrontOrdering } from '../../domain/storefront';
import { type VariantId } from '../../domain/types';

/** Storefront ordering settings by organization (tests and demos set them). */
export class InMemoryStorefrontOrderingSource implements StorefrontOrderingSource {
  private readonly storefronts = new Map<string, StorefrontOrdering>();

  set(storefront: StorefrontOrdering): void {
    this.storefronts.set(storefront.organizationId, storefront);
  }

  get(organizationId: OrganizationId): AsyncResult<StorefrontOrdering | null> {
    return Promise.resolve(ok(this.storefronts.get(organizationId) ?? null));
  }
}

/** What each storefront sells, by organization and variant. */
export class InMemoryOrderCatalog implements OrderCatalog {
  private readonly byKey = new Map<string, CatalogItem>();

  put(organizationId: OrganizationId, item: CatalogItem): void {
    this.byKey.set(`${organizationId}:${item.snapshot.variantId}`, item);
  }

  items(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<CatalogItem[]> {
    return Promise.resolve(
      ok(
        variantIds.flatMap((id) => {
          const item = this.byKey.get(`${organizationId}:${id}`);
          return item === undefined ? [] : [item];
        }),
      ),
    );
  }
}

/** Every variant is in stock unless a test marks it sold out. */
export class InMemoryStockAvailability implements StockAvailability {
  private readonly soldOut = new Set<string>();

  setInStock(organizationId: OrganizationId, variantId: VariantId, inStock: boolean): void {
    const key = `${organizationId}:${variantId}`;
    if (inStock) this.soldOut.delete(key);
    else this.soldOut.add(key);
  }

  inStock(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<ReadonlyMap<string, boolean>> {
    return Promise.resolve(
      ok(new Map(variantIds.map((id) => [id, !this.soldOut.has(`${organizationId}:${id}`)]))),
    );
  }
}
