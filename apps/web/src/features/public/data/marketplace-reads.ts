import 'server-only';
import { type ActorContext, type AsyncResult, type DomainError } from '@pravah/kernel';
import { SITEMAP_SECTIONS, serializeJsonLd } from '@pravah/marketplace';
import { QueryFailedError, getPublicFileUrl } from '@/server/query';
import { toDirectoryQuery, type DirectoryFilters } from '../model/directory-filters';
import { ready, type Loaded } from '../model/loaded';
import { type ImageView, type PageOf } from '../model/types';
import { type MarketplaceWiring } from './marketplace';
import {
  categoryNameMap,
  fileIdsOf,
  toBusinessCard,
  toCategory,
  toCategoryPage,
  toHomeFeed,
  toMapPoint,
  toOfferPage,
  toProductPage,
  toSearchHit,
  toStorefront,
  toSuggestion,
  toWinner,
  type MapContext,
} from './marketplace-mappers';
import { type MarketplaceReads, type SitemapEntry } from './ports';

/** Answers that mean "no such public page" (404), not a failure. */
const NOT_FOUND_CODES = new Set([
  'MARKETPLACE_BUSINESS_NOT_FOUND',
  'MARKETPLACE_PRODUCT_NOT_FOUND',
  'MARKETPLACE_OFFER_NOT_FOUND',
  'MARKETPLACE_CATEGORY_NOT_FOUND',
  'NOT_FOUND',
  'VALIDATION_FAILED',
]);

export const DIRECTORY_PAGE_SIZE = 24;
export const SEARCH_PAGE_SIZE = 20;
export const SUGGESTION_LIMIT = 8;
export const WINNERS_LIMIT = 48;
const MIN_QUERY = 2;
const SITEMAP_LIMIT = 50_000;

function fail(error: DomainError): never {
  throw new QueryFailedError(error.code);
}

async function unwrap<T>(result: Awaited<AsyncResult<T>>): Promise<T> {
  return result.ok ? result.value : fail(result.error);
}

/** `null` for the not-found family, the value otherwise; anything else goes to the error page. */
function orNull<T>(result: Awaited<AsyncResult<T>>): T | null {
  if (result.ok) return result.value;
  if (NOT_FOUND_CODES.has(result.error.code)) return null;
  return fail(result.error);
}

/** Directory filters as the map query takes them (no sort, no paging). */
function mapFilters(filters: DirectoryFilters) {
  const { sort: _sort, ...rest } = toDirectoryQuery(filters);
  return rest;
}

/**
 * The public pages' marketplace reads over the real module (anon client): DTOs map onto view
 * models, every file id of a response resolves to a public URL in one parallel pass (cached per
 * file), and category names come from the module's taxonomy.
 */
export function createMarketplaceReads(wiring: () => MarketplaceWiring, context: () => ActorContext): MarketplaceReads {
  const queries = () => wiring().module.queries;

  async function mapContextFor(value: unknown): Promise<MapContext> {
    const ids = [...fileIdsOf(value)];
    const [files, nodes] = await Promise.all([
      Promise.all(ids.map(async (id) => [id, await getPublicFileUrl(id)] as const)),
      wiring().deps.taxonomy.list(),
    ]);
    const urls = new Map(files.filter(([, file]) => file !== null).map(([id, file]) => [id, file?.url ?? '']));
    return {
      image: (fileId: string | null, alt: string): ImageView | null => {
        const src = fileId ? urls.get(fileId) : undefined;
        return src ? { src, alt } : null;
      },
      categoryNames: categoryNameMap(nodes.ok ? nodes.value : []),
    };
  }

  return {
    async homeFeed() {
      const dto = await unwrap(await queries().getHomeFeed.execute({}, context()));
      return ready(toHomeFeed(dto, await mapContextFor(dto)));
    },
    async nearby({ near, city }) {
      if (!near && !city) return ready([]);
      const input = near ? { latitude: near.latitude, longitude: near.longitude } : { city: city ?? undefined };
      const dto = await unwrap(await queries().getHomeFeed.execute(input, context()));
      const map = await mapContextFor(dto.nearby);
      return ready(dto.nearby.map((business) => toBusinessCard(business, map)));
    },
    async directory(filters, cursor) {
      const dto = await unwrap(
        await queries().listDirectory.execute(
          { ...toDirectoryQuery(filters), ...(cursor ? { cursor } : {}), limit: DIRECTORY_PAGE_SIZE },
          context(),
        ),
      );
      const map = await mapContextFor(dto.items);
      return ready<PageOf<ReturnType<typeof toBusinessCard>>>({
        items: dto.items.map((business) => toBusinessCard(business, map)),
        nextCursor: dto.nextCursor,
      });
    },
    async directoryMap(filters) {
      const points = await unwrap(await queries().getDirectoryMap.execute(mapFilters(filters), context()));
      return ready(points.map(toMapPoint));
    },
    async search(filters, cursor) {
      if (filters.query.trim().length < MIN_QUERY) return ready({ items: [], nextCursor: null });
      const dto = await unwrap(
        await queries().searchAll.execute(
          {
            ...toDirectoryQuery(filters),
            query: filters.query,
            ...(filters.kind ? { kind: filters.kind } : {}),
            ...(cursor ? { cursor } : {}),
            limit: SEARCH_PAGE_SIZE,
          },
          context(),
        ),
      );
      return ready({ items: dto.items.map(toSearchHit), nextCursor: dto.nextCursor });
    },
    async suggest(prefix) {
      if (prefix.trim().length < MIN_QUERY) return ready([]);
      const items = await unwrap(await queries().suggest.execute({ prefix, limit: SUGGESTION_LIMIT }, context()));
      return ready(items.map(toSuggestion));
    },
    async categories() {
      const items = await unwrap(await queries().listCategories.execute({}, context()));
      return ready(items.map(toCategory));
    },
    async categoryPage(categoryKey, filters, cursor) {
      const { category: _category, ...rest } = toDirectoryQuery(filters);
      const dto = orNull(
        await queries().getCategoryPage.execute(
          { ...rest, categoryKey, ...(cursor ? { cursor } : {}), limit: DIRECTORY_PAGE_SIZE },
          context(),
        ),
      );
      return ready(dto ? toCategoryPage(dto, await mapContextFor(dto)) : null);
    },
    async storefront(slug) {
      const dto = orNull(await queries().getStorefrontPublic.execute({ slug }, context()));
      return ready(dto ? toStorefront(dto, await mapContextFor(dto)) : null);
    },
    async productPage(slug, productSlug) {
      const dto = orNull(await queries().getProductPublic.execute({ slug, productSlug }, context()));
      return ready(dto ? toProductPage(dto, await mapContextFor(dto)) : null);
    },
    async offerPage(slug, campaignId) {
      const dto = orNull(await queries().getOfferPublic.execute({ slug, campaignId }, context()));
      return ready(dto ? toOfferPage(dto, await mapContextFor(dto)) : null);
    },
    async winners(slug) {
      const items = await unwrap(
        await queries().listWinners.execute(slug ? { slug, limit: WINNERS_LIMIT } : { limit: WINNERS_LIMIT }, context()),
      );
      return ready(items.map(toWinner));
    },
    async jsonLd(page): Promise<Loaded<string | null>> {
      const docs = orNull(await queries().buildJsonLd.execute(page, context()));
      return ready(docs && docs.length > 0 ? serializeJsonLd(docs) : null);
    },
    async sitemapEntries() {
      const pages = await Promise.all(
        SITEMAP_SECTIONS.map(async (section) =>
          unwrap(await queries().listSitemapEntries.execute({ section, limit: SITEMAP_LIMIT }, context())),
        ),
      );
      return ready(
        pages.flatMap((page) =>
          page.entries.map(
            (entry): SitemapEntry => ({
              path: entry.path,
              lastModified: entry.lastModified,
              changeFrequency: entry.changeFrequency,
              priority: entry.priority,
            }),
          ),
        ),
      );
    },
  };
}
