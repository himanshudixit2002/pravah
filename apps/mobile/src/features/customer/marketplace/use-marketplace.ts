import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DomainFailure, unwrapAsync } from '@/lib/errors';
import { useContainer } from '@/providers/ContainerProvider';
import { useCustomerSources } from '../data/CustomerSourcesProvider';
import { CustomerErrors } from '../data/errors';
import {
  type Announcement,
  type AnnouncementPage,
  type BusinessCard,
  type CampaignDetail,
  type Coordinates,
  type HomeFeed,
  type ProductDetail,
  type SearchFilters,
  type SearchKind,
  type SearchPage,
  type Storefront,
  type Suggestion,
} from '../data/marketplace';
import { customerKeys } from '../data/query-keys';
import {
  useSourceInfiniteQuery,
  useSourceQuery,
  type SourcedInfiniteQuery,
  type SourcedQuery,
} from '../data/use-source-query';
import { useViewer } from '../shared/use-viewer';

/** Coordinates rounded to about a kilometre, so nearby results share one cache entry. */
export function areaKey(near: Coordinates | null): string {
  return near === null ? 'anywhere' : `${near.latitude.toFixed(2)},${near.longitude.toFixed(2)}`;
}

export function useHomeFeed(near: Coordinates | null): SourcedQuery<HomeFeed> {
  const { marketplace } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: marketplace,
    queryKey: customerKeys.marketplace.home(viewer.key, areaKey(near)),
    run: (source) => unwrapAsync(source.getHomeFeed({ near }, viewer.actor())),
  });
}

export interface SearchRequest {
  readonly query: string;
  readonly kind: SearchKind | null;
  readonly filters: SearchFilters;
}

export function useSearch(
  request: SearchRequest,
  enabled = true,
): SourcedInfiniteQuery<SearchPage> {
  const { marketplace } = useCustomerSources();
  const viewer = useViewer();
  return useSourceInfiniteQuery({
    source: marketplace,
    queryKey: customerKeys.marketplace.search(
      viewer.key,
      JSON.stringify({ ...request, filters: { ...request.filters, near: areaKey(request.filters.near) } }),
    ),
    run: (source, cursor) =>
      unwrapAsync(
        source.search(
          { query: request.query, kind: request.kind, filters: request.filters, cursor },
          viewer.actor(),
        ),
      ),
    nextCursor: (page) => page.nextCursor,
    enabled,
  });
}

/** Instant suggestions from the second character typed. */
export function useSuggestions(prefix: string): SourcedQuery<readonly Suggestion[]> {
  const { marketplace } = useCustomerSources();
  const viewer = useViewer();
  const trimmed = prefix.trim();
  return useSourceQuery({
    source: marketplace,
    queryKey: customerKeys.marketplace.suggest(trimmed.toLowerCase()),
    run: (source) => unwrapAsync(source.suggest({ prefix: trimmed }, viewer.actor())),
    enabled: trimmed.length >= 2,
    staleTime: 5 * 60_000,
  });
}

export function useRecentSearches(): SourcedQuery<readonly string[]> {
  const { marketplace } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: marketplace,
    queryKey: customerKeys.marketplace.recentSearches(viewer.key),
    run: (source) => unwrapAsync(source.listRecentSearches({}, viewer.actor())),
    enabled: viewer.signedIn,
  });
}

/** Remembers a submitted search for the signed-in customer (visitors keep no history). */
export function useRecordRecentSearch() {
  const { marketplace } = useCustomerSources();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (query: string) => {
      if (marketplace === null || !viewer.signedIn) return;
      await unwrapAsync(marketplace.recordRecentSearch({ query }, viewer.actor()));
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: customerKeys.marketplace.recentSearches(viewer.key),
      });
    },
  });
}

export function useStorefront(slug: string): SourcedQuery<Storefront> {
  const { marketplace } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: marketplace,
    queryKey: customerKeys.marketplace.storefront(viewer.key, slug),
    run: (source) => unwrapAsync(source.getStorefront({ slug }, viewer.actor())),
    enabled: slug !== '',
  });
}

export function useProduct(slug: string, productSlug: string): SourcedQuery<ProductDetail> {
  const { marketplace } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: marketplace,
    queryKey: customerKeys.marketplace.product(viewer.key, slug, productSlug),
    run: (source) => unwrapAsync(source.getProduct({ slug, productSlug }, viewer.actor())),
    enabled: slug !== '' && productSlug !== '',
  });
}

export function useCampaign(slug: string, campaignId: string): SourcedQuery<CampaignDetail> {
  const { marketplace } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: marketplace,
    queryKey: customerKeys.marketplace.campaign(viewer.key, slug, campaignId),
    run: (source) => unwrapAsync(source.getCampaign({ slug, campaignId }, viewer.actor())),
    enabled: slug !== '' && campaignId !== '',
  });
}

export function useFollowing(): SourcedQuery<readonly BusinessCard[]> {
  const { marketplace } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: marketplace,
    queryKey: customerKeys.marketplace.following(viewer.key),
    run: (source) => unwrapAsync(source.listFollowing({}, viewer.actor())),
    enabled: viewer.signedIn,
  });
}

export function useFollowingFeed(): SourcedInfiniteQuery<AnnouncementPage> {
  const { marketplace } = useCustomerSources();
  const viewer = useViewer();
  return useSourceInfiniteQuery({
    source: marketplace,
    queryKey: customerKeys.marketplace.feed(viewer.key),
    run: (source, cursor) => unwrapAsync(source.getFollowingFeed({ cursor }, viewer.actor())),
    nextCursor: (page) => page.nextCursor,
    enabled: viewer.signedIn,
  });
}

export function useAnnouncement(
  organizationId: string,
  announcementId: string,
): SourcedQuery<Announcement> {
  const { marketplace } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: marketplace,
    queryKey: customerKeys.marketplace.announcement(viewer.key, announcementId),
    run: (source) =>
      unwrapAsync(source.getAnnouncement({ organizationId, announcementId }, viewer.actor())),
    enabled: viewer.signedIn && organizationId !== '' && announcementId !== '',
  });
}

/**
 * Follow or unfollow a business. The storefront flips at once (optimistic) and rolls back if the
 * server refuses; followers lists and the feed refresh afterwards.
 */
export function useFollowToggle(slug: string) {
  const { marketplace } = useCustomerSources();
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  const storefrontKey = customerKeys.marketplace.storefront(viewer.key, slug);
  return useMutation({
    mutationFn: async ({ organizationId, follow }: { organizationId: string; follow: boolean }) => {
      if (marketplace === null) throw new DomainFailure(CustomerErrors.SourceUnavailable());
      const input = { organizationId };
      await unwrapAsync(
        follow ? marketplace.follow(input, viewer.actor()) : marketplace.unfollow(input, viewer.actor()),
      );
    },
    onMutate: async ({ follow }) => {
      await queryClient.cancelQueries({ queryKey: storefrontKey });
      const previous = queryClient.getQueryData<Storefront>(storefrontKey);
      if (previous !== undefined) {
        queryClient.setQueryData<Storefront>(storefrontKey, {
          ...previous,
          following: follow,
          followerCount: Math.max(0, previous.followerCount + (follow ? 1 : -1)),
        });
      }
      return { previous };
    },
    onError: (_error, _variables, context) => {
      container.haptics.play('actionFailed');
      if (context?.previous !== undefined) queryClient.setQueryData(storefrontKey, context.previous);
    },
    onSuccess: () => {
      container.haptics.play('actionConfirmed');
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: customerKeys.marketplace.following(viewer.key) });
      void queryClient.invalidateQueries({ queryKey: customerKeys.marketplace.feed(viewer.key) });
      void queryClient.invalidateQueries({ queryKey: storefrontKey });
    },
  });
}
