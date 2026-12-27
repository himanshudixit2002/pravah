'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Input } from '@pravah/ui-web/components/input';
import { Pagination } from '@pravah/ui-web/components/pagination';
import { ChevronRight, ChevronsLeft, Search, X } from 'lucide-react';
import type { Route } from 'next';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import { formatNumber } from '@/i18n/format';
import { cn } from '@/lib/cn';
import { pageCountFor, readTableState, writeTableState, type TableUrlPatch } from './url-state';

/**
 * How the list pages. Module list queries return keyset pages (`Page<T>`: `items`, `nextCursor`):
 * use `cursor` and pass `readTableState(...).cursor` back to the query. `pages` is for lists with an
 * exact count (`total`).
 */
export type DataTablePaging =
  | { readonly kind: 'cursor'; readonly nextCursor: string | null }
  | { readonly kind: 'pages'; readonly total: number; readonly pageSize: number };

export interface DataTableShellProps {
  readonly paging: DataTablePaging;
  /** URL keys owned by the filter controls in `filters` (so "clear" knows what to remove). */
  readonly filterKeys?: readonly string[];
  /** Filter controls; they call `useTableUrl().update({ filters })`-style patches via the URL. */
  readonly filters?: ReactNode;
  readonly searchLabel?: string;
  readonly className?: string;
  /** The table itself, rendered by the page from server data for the current URL. */
  readonly children: ReactNode;
}

const SEARCH_DEBOUNCE_MS = 300;

/**
 * Navigates to the same page with a patched query string, inside a transition (no scroll jump).
 * Filters replace the history entry; following a cursor pushes one, so Back is "previous page".
 */
export function useTableUrl() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const update = (patch: TableUrlPatch, history: 'replace' | 'push' = 'replace') => {
    const query = writeTableState(searchParams.toString(), patch);
    const href = `${pathname}${query ? `?${query}` : ''}` as Route;
    startTransition(() => {
      if (history === 'push') router.push(href, { scroll: false });
      else router.replace(href, { scroll: false });
    });
  };
  return { searchParams, update, pending };
}

/**
 * Search box, filter slot and pagination around a server-rendered table, all synced to the URL.
 * The page reads the same `searchParams` (with `readTableState`) and queries the use case, so the
 * table is always rendered on the server for the current filters.
 */
export function DataTableShell({
  paging,
  filterKeys = [],
  filters,
  searchLabel,
  className,
  children,
}: DataTableShellProps) {
  const t = useTranslations('common');
  const { searchParams, update, pending } = useTableUrl();
  const state = readTableState(searchParams, filterKeys);
  const [query, setQuery] = useState(state.q);

  useEffect(() => {
    if (query.trim() === state.q) return undefined;
    const timer = window.setTimeout(() => update({ q: query }), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  });

  const hasFilters = state.q !== '' || Object.keys(state.filters).length > 0;
  const clear = () => {
    setQuery('');
    update({ q: '', filters: Object.fromEntries(filterKeys.map((key) => [key, null])) });
  };

  return (
    <section className={cn('flex flex-col gap-4', className)} aria-busy={pending}>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative w-full sm:max-w-xs">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('table.search')}
            aria-label={searchLabel ?? t('actions.search')}
            className="pl-9"
          />
        </div>
        {filters}
        {hasFilters ? (
          <Button variant="ghost" size="sm" leadingIcon={<X />} onClick={clear}>
            {t('table.clearFilters')}
          </Button>
        ) : null}
      </div>
      <div className={cn('transition-opacity duration-fast', pending && 'opacity-60')}>
        {children}
      </div>
      {paging.kind === 'pages' && paging.total > paging.pageSize ? (
        <Pagination
          page={state.page}
          pageCount={pageCountFor(paging.total, paging.pageSize)}
          total={paging.total}
          pageSize={paging.pageSize}
          onPageChange={(page) => update({ page })}
          disabled={pending}
          labels={{
            navigation: t('pagination.label'),
            previous: t('pagination.previous'),
            next: t('pagination.next'),
            page: (page) => t('pagination.page', { page }),
            summary: (from, to, count) =>
              t('pagination.showing', {
                from: formatNumber(from),
                to: formatNumber(to),
                total: formatNumber(count),
              }),
          }}
        />
      ) : null}
      {paging.kind === 'cursor' && (state.cursor !== null || paging.nextCursor !== null) ? (
        <nav aria-label={t('pagination.label')} className="flex items-center justify-end gap-2">
          {state.cursor !== null ? (
            <Button
              variant="ghost"
              size="sm"
              leadingIcon={<ChevronsLeft />}
              disabled={pending}
              onClick={() => update({ cursor: null }, 'push')}
            >
              {t('pagination.first')}
            </Button>
          ) : null}
          {paging.nextCursor !== null ? (
            <Button
              variant="outline"
              size="sm"
              trailingIcon={<ChevronRight />}
              disabled={pending}
              onClick={() => update({ cursor: paging.nextCursor }, 'push')}
            >
              {t('pagination.next')}
            </Button>
          ) : null}
        </nav>
      ) : null}
    </section>
  );
}
