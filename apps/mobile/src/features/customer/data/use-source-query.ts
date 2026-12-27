import {
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
  type QueryKey,
  type UseInfiniteQueryResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { DomainFailure } from '@/lib/errors';
import { CustomerErrors } from './errors';

/** A query against a data port that may not be wired yet. */
export interface SourcedQuery<T> {
  /** False while the module behind the data is not wired: nothing is fetched. */
  readonly available: boolean;
  readonly query: UseQueryResult<T>;
}

export interface SourcedInfiniteQuery<T> {
  readonly available: boolean;
  readonly query: UseInfiniteQueryResult<InfiniteData<T, string | null>>;
}

/** `refetch()` ignores `enabled`, so the unbound case still fails with a stable code. */
function unavailable(): Promise<never> {
  return Promise.reject(new DomainFailure(CustomerErrors.SourceUnavailable()));
}

export interface SourceQueryOptions<S, T> {
  readonly source: S | null;
  readonly queryKey: QueryKey;
  readonly run: (source: S) => Promise<T>;
  readonly enabled?: boolean;
  /** Keep sensitive or non-JSON results out of the offline snapshot. */
  readonly persist?: boolean;
  readonly staleTime?: number;
  /** A fixed interval, or one decided from the latest data (a live draw polls, a finished one stops). */
  readonly refetchInterval?: number | false | ((data: T | undefined) => number | false);
}

/** `useQuery` over an optional port: disabled (and reported unavailable) while it is unbound. */
export function useSourceQuery<S, T>({
  source,
  queryKey,
  run,
  enabled = true,
  persist = true,
  staleTime,
  refetchInterval,
}: SourceQueryOptions<S, T>): SourcedQuery<T> {
  const query = useQuery({
    queryKey,
    queryFn: () => (source === null ? unavailable() : run(source)),
    enabled: source !== null && enabled,
    meta: { persist },
    ...(staleTime === undefined ? {} : { staleTime }),
    ...(refetchInterval === undefined
      ? {}
      : {
          refetchInterval:
            typeof refetchInterval === 'function'
              ? (current: { readonly state: { readonly data: T | undefined } }) =>
                  refetchInterval(current.state.data)
              : refetchInterval,
        }),
  });
  return { available: source !== null, query };
}

export interface SourceInfiniteQueryOptions<S, T> {
  readonly source: S | null;
  readonly queryKey: QueryKey;
  readonly run: (source: S, cursor: string | null) => Promise<T>;
  readonly nextCursor: (page: T) => string | null;
  readonly enabled?: boolean;
}

/** Keyset-paged lists (search, purchases, feed, reviews) over an optional port. */
export function useSourceInfiniteQuery<S, T>({
  source,
  queryKey,
  run,
  nextCursor,
  enabled = true,
}: SourceInfiniteQueryOptions<S, T>): SourcedInfiniteQuery<T> {
  const query = useInfiniteQuery<T, Error, InfiniteData<T, string | null>, QueryKey, string | null>({
    queryKey,
    queryFn: ({ pageParam }) => (source === null ? unavailable() : run(source, pageParam)),
    initialPageParam: null,
    getNextPageParam: (page) => nextCursor(page),
    enabled: source !== null && enabled,
  });
  return { available: source !== null, query };
}
