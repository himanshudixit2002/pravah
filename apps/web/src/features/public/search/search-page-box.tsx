'use client';

import { useEffect } from 'react';
import { type RecentSearchView } from '../model/types';
import { recordRecentSearch } from '../server/actions';
import { SearchBox } from './search-box';

/**
 * The search page's own box, prefilled with the query. Every search lands on this page, so the
 * page records it here for signed-in visitors (their "recent searches"); signed out, nothing is
 * stored.
 */
export function SearchPageBox({
  query,
  recent,
  signedIn,
}: {
  readonly query: string;
  readonly recent: readonly RecentSearchView[];
  readonly signedIn: boolean;
}) {
  useEffect(() => {
    if (signedIn && query) void recordRecentSearch({ query });
  }, [signedIn, query]);
  return (
    <SearchBox key={query} defaultValue={query} recent={recent} size="lg" />
  );
}
