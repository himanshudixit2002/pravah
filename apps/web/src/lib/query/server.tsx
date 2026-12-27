import 'server-only';
import { dehydrate, HydrationBoundary, type QueryClient } from '@tanstack/react-query';
import { cache, type ReactNode } from 'react';
import { makeQueryClient } from './query-client';

/** The request's server-side query client: Server Components prefetch into it. */
export const getServerQueryClient = cache(makeQueryClient);

/**
 * Hands the server client's queries to the browser cache: render it around the Client Components
 * whose `useQuery` calls use the same keys, after starting (or awaiting) the prefetches.
 */
export function HydrateQueries({
  client,
  children,
}: {
  readonly client: QueryClient;
  readonly children: ReactNode;
}) {
  return <HydrationBoundary state={dehydrate(client)}>{children}</HydrationBoundary>;
}
