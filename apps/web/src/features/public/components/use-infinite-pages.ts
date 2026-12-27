'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { type PageOf } from '../model/types';

export interface InfinitePages<T> {
  readonly items: readonly T[];
  readonly hasMore: boolean;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly loadMore: () => void;
}

/**
 * Keyset pagination for a list whose first page came from the server: `loadMore` fetches the next
 * cursor once at a time and appends. A small hook instead of TanStack Query keeps public pages'
 * first-load JavaScript down; remount (a `key`) to start over when the filters change.
 */
export function useInfinitePages<T>(
  initial: PageOf<T>,
  fetchPage: (cursor: string) => Promise<PageOf<T>>,
): InfinitePages<T> {
  const [items, setItems] = useState<readonly T[]>(initial.items);
  const [cursor, setCursor] = useState<string | null>(initial.nextCursor);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(false);
  const fetchRef = useRef(fetchPage);

  useEffect(() => {
    fetchRef.current = fetchPage;
  }, [fetchPage]);

  const loadMore = useCallback(() => {
    if (cursor === null || inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    setFailed(false);
    fetchRef
      .current(cursor)
      .then((page) => {
        setItems((current) => [...current, ...page.items]);
        setCursor(page.nextCursor);
      })
      .catch(() => setFailed(true))
      .finally(() => {
        inFlight.current = false;
        setLoading(false);
      });
  }, [cursor]);

  return { items, hasMore: cursor !== null, loading, failed, loadMore };
}
