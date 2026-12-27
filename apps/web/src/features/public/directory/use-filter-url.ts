'use client';

import type { Route } from 'next';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useTransition } from 'react';
import {
  parseDirectoryFilters,
  parseSearchFilters,
  serializeDirectoryFilters,
  serializeSearchFilters,
  toQueryString,
  type DirectoryFilters,
} from '../model/directory-filters';

export type FilterMode = 'directory' | 'search';

/**
 * Filters live in the URL: this hook reads them from the current search params and writes changes
 * back with `router.replace` (no history entry per toggle, no scroll jump) inside a transition, so
 * the server re-renders the results while the old ones stay on screen. Search mode keeps the query
 * and result type as they are.
 */
export function useFilterUrl(mode: FilterMode) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const search = params.toString();
  const filters = useMemo(
    () => (mode === 'search' ? parseSearchFilters(new URLSearchParams(search)) : parseDirectoryFilters(new URLSearchParams(search))),
    [mode, search],
  );

  const hrefFor = useCallback(
    (patch: Partial<DirectoryFilters>): string => {
      const current = new URLSearchParams(search);
      const query =
        mode === 'search'
          ? serializeSearchFilters({ ...parseSearchFilters(current), ...patch })
          : serializeDirectoryFilters({ ...parseDirectoryFilters(current), ...patch });
      return `${pathname}${toQueryString(query)}`;
    },
    [mode, pathname, search],
  );

  const apply = useCallback(
    (patch: Partial<DirectoryFilters>) => {
      const href = hrefFor(patch);
      startTransition(() => {
        router.replace(href as Route, { scroll: false });
      });
    },
    [hrefFor, router],
  );

  return { filters, apply, hrefFor, pending } as const;
}
