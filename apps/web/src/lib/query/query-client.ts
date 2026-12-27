import { QueryClient, defaultShouldDehydrateQuery, isServer } from '@tanstack/react-query';

/** One-minute freshness: dashboards poll by focus, and mutations invalidate what they change. */
export const DEFAULT_STALE_TIME_MS = 60_000;

/**
 * Defaults shared by the browser client and the per-request server client. Pending queries are
 * dehydrated too, so a Server Component can start a prefetch without awaiting it and the browser
 * picks up the result when it streams in.
 */
export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: DEFAULT_STALE_TIME_MS, retry: 1 },
      dehydrate: {
        shouldDehydrateQuery: (query) =>
          defaultShouldDehydrateQuery(query) || query.state.status === 'pending',
      },
    },
  });
}

let browserQueryClient: QueryClient | undefined;

/** A fresh client per server render, one shared client in the browser. */
export function getQueryClient(): QueryClient {
  if (isServer) return makeQueryClient();
  browserQueryClient ??= makeQueryClient();
  return browserQueryClient;
}
