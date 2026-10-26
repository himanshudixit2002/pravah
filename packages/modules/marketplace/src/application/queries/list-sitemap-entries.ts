import { ok, type ActorContext, type AsyncResult, type PageRequest } from '@pravah/kernel';
import {
  ListSitemapEntriesInputSchema,
  type ListSitemapEntriesInput,
  type SitemapEntryDto,
  type SitemapPageDto,
} from '../../contracts/seo';
import { absoluteUrl } from '../../domain/json-ld';
import {
  businessSitemapEntries,
  categorySitemapEntries,
  offerSitemapEntry,
  productSitemapEntry,
  staticSitemapEntries,
  type SitemapEntry,
} from '../../domain/sitemap';
import { type MarketplaceDeps } from '../deps';
import { parseInput } from '../validate';

/** One sitemap file holds at most 50 000 URLs; the web's sitemap index pages through sections. */
export const SITEMAP_PAGE_SIZE = 10_000;

/**
 * Data for the dynamic sitemap, one section at a time (static routes, categories, storefronts,
 * products, live offers), keyset paged for large marketplaces.
 */
export class ListSitemapEntriesQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'sitemap' | 'taxonomy' | 'config'>) {}

  async execute(input: ListSitemapEntriesInput, ctx: ActorContext): AsyncResult<SitemapPageDto> {
    const parsed = parseInput(ListSitemapEntriesInputSchema, input);
    if (!parsed.ok) return parsed;
    const { section } = parsed.value;
    if (section === 'static') return ok(this.page(staticSitemapEntries(), null));
    if (section === 'categories') {
      const nodes = await this.deps.taxonomy.list();
      if (!nodes.ok) return nodes;
      return ok(this.page(categorySitemapEntries(nodes.value), null));
    }
    // Sitemap pages are far larger than UI pages, so the kernel's 100-row cap does not apply.
    const limit = parsed.value.limit ?? SITEMAP_PAGE_SIZE;
    const page: PageRequest =
      parsed.value.cursor === undefined ? { limit } : { limit, cursor: parsed.value.cursor };
    const rows = await this.deps.sitemap.rows(section, ctx.clock.now(), page);
    if (!rows.ok) return rows;
    const entries = rows.value.items.flatMap((row): SitemapEntry[] => {
      switch (section) {
        case 'businesses':
          return businessSitemapEntries(row.businessSlug, row.updatedAt);
        case 'products':
          return [productSitemapEntry(row.businessSlug, row.slug, row.updatedAt)];
        case 'offers':
          return [offerSitemapEntry(row.businessSlug, row.slug, row.updatedAt)];
      }
    });
    return ok(this.page(entries, rows.value.nextCursor));
  }

  private page(entries: readonly SitemapEntry[], nextCursor: string | null): SitemapPageDto {
    return {
      entries: entries.map((e): SitemapEntryDto => ({
        path: e.path,
        url: absoluteUrl(this.deps.config.siteUrl, e.path),
        lastModified: e.lastModified?.toISOString() ?? null,
        changeFrequency: e.changeFrequency,
        priority: e.priority,
      })),
      nextCursor,
    };
  }
}
