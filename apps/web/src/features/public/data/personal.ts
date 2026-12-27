import 'server-only';
import { type ActorContext } from '@pravah/kernel';
import { getPublicFileUrl, QueryFailedError } from '@/server/query';
import { getRequestActor } from '@/server/actor';
import { ready, type Loaded } from '../model/loaded';
import { type ImageView, type PersonalHomeView, type RecentSearchView } from '../model/types';
import { getRequestMarketplace } from './marketplace';
import { categoryNameMap, fileIdsOf, toPersonalHome } from './marketplace-mappers';

/**
 * The signed-in visitor's own bits of public pages: home sections (followed businesses, expiring
 * vouchers, upcoming draws), recent searches and whether they follow a business. Per request and
 * uncached (they read the session), so pages render them inside `<Suspense>`. `null` means the
 * visitor is signed out and the section is simply not shown. All three go through the
 * marketplace module on the visitor's own session (RLS: own rows only).
 */
async function signedInContext(): Promise<ActorContext | null> {
  const actor = await getRequestActor();
  return actor.session ? actor.ctx : null;
}

export async function loadPersonalHome(): Promise<Loaded<PersonalHomeView> | null> {
  const ctx = await signedInContext();
  if (!ctx) return null;
  const { module, deps } = await getRequestMarketplace();
  const feed = await module.queries.getHomeFeed.execute({}, ctx);
  if (!feed.ok) throw new QueryFailedError(feed.error.code);
  const personal = feed.value.personal;
  if (!personal) return null;
  const ids = [...fileIdsOf(personal)];
  const [files, nodes] = await Promise.all([
    Promise.all(ids.map(async (id) => [id, await getPublicFileUrl(id)] as const)),
    deps.taxonomy.list(),
  ]);
  const urls = new Map(files.filter(([, file]) => file !== null).map(([id, file]) => [id, file?.url ?? '']));
  return ready(
    toPersonalHome(personal, {
      image: (fileId: string | null, alt: string): ImageView | null => {
        const src = fileId ? urls.get(fileId) : undefined;
        return src ? { src, alt } : null;
      },
      categoryNames: categoryNameMap(nodes.ok ? nodes.value : []),
    }),
  );
}

export async function loadRecentSearches(): Promise<Loaded<readonly RecentSearchView[]> | null> {
  const ctx = await signedInContext();
  if (!ctx) return null;
  const { module } = await getRequestMarketplace();
  const searches = await module.queries.listRecentSearches.execute({}, ctx);
  if (!searches.ok) throw new QueryFailedError(searches.error.code);
  return ready(searches.value.map((search) => ({ query: search.query, searchedAt: search.searchedAt })));
}

/** Whether the signed-in visitor follows the business with this slug. */
export async function loadFollowState(slug: string): Promise<Loaded<boolean> | null> {
  const ctx = await signedInContext();
  if (!ctx) return null;
  const { module } = await getRequestMarketplace();
  const storefront = await module.queries.getStorefrontPublic.execute({ slug }, ctx);
  if (storefront.ok) return ready(storefront.value.following ?? false);
  if (storefront.error.code === 'MARKETPLACE_BUSINESS_NOT_FOUND') return ready(false);
  throw new QueryFailedError(storefront.error.code);
}

/** Whether a visitor is signed in, for pages that adapt a call to action (claim, write a review). */
export async function isSignedIn(): Promise<boolean> {
  return (await signedInContext()) !== null;
}
