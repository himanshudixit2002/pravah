import {
  ok,
  type AsyncResult,
  type OrganizationId,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { type SortKey } from '../../domain/directory-query';
import { type BusinessProduct, type PublicProductRepository } from '../../domain/ports';
import { type PublicProduct } from '../../domain/public-product';
import { averageOf } from '../../domain/rating';
import { type ProductId } from '../../domain/types';
import { keysetPage, mapPage } from './paging';
import { type InMemoryMarketplaceStore } from './store';

/** Featured first, then newest: one descending number (featured adds 10^13 to the epoch ms). */
export function showcaseKey(product: Pick<PublicProduct, 'isFeatured' | 'publishedAt'>): SortKey {
  return {
    n: (product.isFeatured ? 10_000_000_000_000 : 0) + product.publishedAt.getTime(),
    t: null,
  };
}

export class InMemoryPublicProductRepository implements PublicProductRepository {
  constructor(private readonly store: InMemoryMarketplaceStore) {}

  /** Ratings belong to reviews: the announced aggregate wins, then the previous copy's numbers. */
  upsert(product: PublicProduct): AsyncResult<void> {
    const previous = this.store.products.get(product.productId);
    const announced = this.store.productRating(product.organizationId, product.productId);
    this.store.products.set(product.productId, {
      ...product,
      ratingAverage: announced
        ? averageOf(announced)
        : (previous?.ratingAverage ?? product.ratingAverage),
      ratingCount: announced ? announced.count : (previous?.ratingCount ?? product.ratingCount),
    });
    return Promise.resolve(ok());
  }

  remove(organizationId: OrganizationId, productId: ProductId): AsyncResult<void> {
    const found = this.store.products.get(productId);
    if (found?.organizationId === organizationId) this.store.products.delete(productId);
    return Promise.resolve(ok());
  }

  find(organizationId: OrganizationId, productId: ProductId): AsyncResult<PublicProduct | null> {
    const found = this.store.products.get(productId);
    return Promise.resolve(ok(found?.organizationId === organizationId ? found : null));
  }

  findBySlug(businessSlug: string, productSlug: string): AsyncResult<BusinessProduct | null> {
    const business = [...this.store.directory.values()].find(
      (e) => e.isListed && e.slug === businessSlug.toLowerCase(),
    );
    if (business === undefined) return Promise.resolve(ok(null));
    const product = [...this.store.products.values()].find(
      (p) => p.organizationId === business.organizationId && p.slug === productSlug,
    );
    return Promise.resolve(ok(product === undefined ? null : { business, product }));
  }

  listForBusiness(
    organizationId: OrganizationId,
    page: PageRequest,
  ): AsyncResult<Page<PublicProduct>> {
    const rows = [...this.store.products.values()]
      .filter((p) => p.organizationId === organizationId)
      .map((p) => ({ item: p, key: showcaseKey(p), id: p.productId }));
    return Promise.resolve(ok(mapPage(keysetPage(rows, 'newest', page), (p) => p)));
  }

  listByCategory(categoryKeys: readonly string[], limit: number): AsyncResult<PublicProduct[]> {
    const products = [...this.store.products.values()]
      .filter((p) => p.categoryKey !== null && categoryKeys.includes(p.categoryKey))
      .filter((p) => this.store.listedEntry(p.organizationId) !== null)
      .sort(
        (a, b) =>
          (showcaseKey(b).n ?? 0) - (showcaseKey(a).n ?? 0) ||
          a.productId.localeCompare(b.productId),
      );
    return Promise.resolve(ok(products.slice(0, limit)));
  }
}
