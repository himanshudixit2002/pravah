'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Spinner } from '@pravah/ui-web/components/spinner';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { useTranslations } from 'next-intl';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BusinessCard } from '../components/business-card';
import { useInfinitePages } from '../components/use-infinite-pages';
import { useMediaQuery } from '../components/use-media-query';
import { type Loaded } from '../model/loaded';
import { type BusinessCardView, type PageOf } from '../model/types';

/** Where further pages come from: `GET /businesses/results?<filters>&cursor=` (cached reads). */
export const RESULTS_ENDPOINT = '/businesses/results';
const ESTIMATED_ROW_PX = 380;

export async function fetchResultsPage(queryString: string, cursor: string): Promise<PageOf<BusinessCardView>> {
  const params = new URLSearchParams(queryString);
  params.set('cursor', cursor);
  const response = await fetch(`${RESULTS_ENDPOINT}?${params.toString()}`, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`directory page failed: ${response.status}`);
  const loaded = (await response.json()) as Loaded<PageOf<BusinessCardView>>;
  if (loaded.status !== 'ready') throw new Error('directory source not connected');
  return loaded.value;
}

function useColumns(): number {
  const xl = useMediaQuery('(min-width: 1280px)');
  const lg = useMediaQuery('(min-width: 1024px)');
  const sm = useMediaQuery('(min-width: 640px)');
  return xl ? 4 : lg ? 3 : sm ? 2 : 1;
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let index = 0; index < items.length; index += size) rows.push(items.slice(index, index + size));
  return rows;
}

/**
 * The directory's results: a window-virtualised grid (only the rows near the viewport are in the
 * DOM, so thousands of businesses stay smooth) with infinite scroll. The first page is rendered on
 * the server; the next ones load as the last row approaches. The page keys this component by its
 * filters, so changing them starts a fresh list.
 */
export function BusinessResults({ initial, queryString }: { readonly initial: PageOf<BusinessCardView>; readonly queryString: string }) {
  const t = useTranslations('public.common');
  const columns = useColumns();
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const pages = useInfinitePages(initial, (cursor) => fetchResultsPage(queryString, cursor));
  const rows = chunk(pages.items, columns);
  const showFooter = pages.hasMore || pages.failed || rows.length > 0;

  useLayoutEffect(() => {
    setScrollMargin(listRef.current?.offsetTop ?? 0);
  }, []);

  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => ESTIMATED_ROW_PX,
    overscan: 3,
    scrollMargin,
  });
  const virtualRows = virtualizer.getVirtualItems();
  const lastIndex = virtualRows.at(-1)?.index ?? -1;
  const { hasMore, loading, failed, loadMore } = pages;

  useEffect(() => {
    if (lastIndex >= rows.length - 2 && hasMore && !loading && !failed) loadMore();
  }, [lastIndex, rows.length, hasMore, loading, failed, loadMore]);

  return (
    <div>
      <div ref={listRef} role="list" className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
        {virtualRows.map((row) => (
          <div
            key={row.key}
            data-index={row.index}
            ref={virtualizer.measureElement}
            className="absolute inset-x-0 top-0 grid gap-4 pb-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            style={{ transform: `translateY(${row.start - virtualizer.options.scrollMargin}px)` }}
          >
            {(rows[row.index] ?? []).map((business) => (
              <div key={business.id} role="listitem">
                <BusinessCard business={business} />
              </div>
            ))}
          </div>
        ))}
      </div>
      {showFooter ? (
        <div className="flex min-h-16 items-center justify-center py-6" aria-live="polite">
          {loading ? (
            <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner className="size-4" />
              {t('loadingMore')}
            </span>
          ) : failed ? (
            <span className="inline-flex items-center gap-3 text-sm text-muted-foreground">
              {t('loadFailed')}
              <Button type="button" size="sm" variant="outline" onClick={loadMore}>
                {t('retry')}
              </Button>
            </span>
          ) : hasMore ? (
            <Button type="button" variant="outline" onClick={loadMore}>
              {t('loadMore')}
            </Button>
          ) : (
            <span className="text-sm text-muted-foreground">{t('endOfList')}</span>
          )}
        </div>
      ) : null}
    </div>
  );
}
