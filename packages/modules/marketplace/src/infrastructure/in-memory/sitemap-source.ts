import { ok, type AsyncResult, type Page, type PageRequest } from '@pravah/kernel';
import { type SitemapKind, type SitemapRow, type SitemapSource } from '../../domain/ports';
import { keysetPage, mapPage, timeKey, type Keyed } from './paging';
import { type InMemoryMarketplaceStore } from './store';

/** Sitemap rows of listed businesses: storefronts, their products and their live offers. */
export class InMemorySitemapSource implements SitemapSource {
  constructor(private readonly store: InMemoryMarketplaceStore) {}

  rows(kind: SitemapKind, now: Date, page: PageRequest): AsyncResult<Page<SitemapRow>> {
    const rows: Keyed<SitemapRow>[] = [];
    if (kind === 'businesses') {
      for (const entry of this.store.directory.values()) {
        if (entry.isListed)
          rows.push(this.row(entry.slug, entry.slug, entry.refreshedAt, entry.organizationId));
      }
    } else if (kind === 'products') {
      for (const product of this.store.products.values()) {
        const business = this.store.listedEntry(product.organizationId);
        if (business)
          rows.push(this.row(business.slug, product.slug, product.updatedAt, product.productId));
      }
    } else {
      for (const offer of this.store.liveOffers(now)) {
        const business = this.store.listedEntry(offer.organizationId);
        if (business)
          rows.push(this.row(business.slug, offer.campaignId, offer.updatedAt, offer.campaignId));
      }
    }
    return Promise.resolve(ok(mapPage(keysetPage(rows, 'newest', page), (r) => r)));
  }

  private row(businessSlug: string, slug: string, updatedAt: Date, id: string): Keyed<SitemapRow> {
    return { item: { businessSlug, slug, updatedAt }, key: timeKey(updatedAt), id };
  }
}
