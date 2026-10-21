'use client';

import { forwardRef, useEffect, useRef, type HTMLAttributes, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Ellipsis } from 'lucide-react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { formatNumber } from '../lib/number-format';
import { Button } from './button';

export interface PaginationLabels {
  navigation: string;
  previous: string;
  next: string;
  page: (page: number) => string;
  summary: (from: number, to: number, total: number) => string;
}

const DEFAULT_LABELS: PaginationLabels = {
  navigation: 'Pagination',
  previous: 'Previous page',
  next: 'Next page',
  page: (page) => `Page ${page}`,
  summary: (from, to, total) =>
    `${formatNumber(from)}–${formatNumber(to)} of ${formatNumber(total)}`,
};

export interface PaginationProps extends Omit<HTMLAttributes<HTMLElement>, 'onChange'> {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  /** Pages shown either side of the current one before collapsing to an ellipsis. */
  siblings?: number | undefined;
  /** Provide with `pageSize` to render "1–20 of 134". */
  total?: number | undefined;
  pageSize?: number | undefined;
  labels?: Partial<PaginationLabels> | undefined;
  disabled?: boolean | undefined;
}

export function paginationRange(
  page: number,
  pageCount: number,
  siblings = 1,
): (number | 'ellipsis')[] {
  const totalNumbers = siblings * 2 + 5;
  if (pageCount <= totalNumbers) return Array.from({ length: pageCount }, (_, i) => i + 1);
  const left = Math.max(page - siblings, 1);
  const right = Math.min(page + siblings, pageCount);
  const showLeftDots = left > 2;
  const showRightDots = right < pageCount - 1;
  if (!showLeftDots && showRightDots) {
    const count = 3 + 2 * siblings;
    return [...Array.from({ length: count }, (_, i) => i + 1), 'ellipsis', pageCount];
  }
  if (showLeftDots && !showRightDots) {
    const count = 3 + 2 * siblings;
    return [1, 'ellipsis', ...Array.from({ length: count }, (_, i) => pageCount - count + i + 1)];
  }
  return [
    1,
    'ellipsis',
    ...Array.from({ length: right - left + 1 }, (_, i) => left + i),
    'ellipsis',
    pageCount,
  ];
}

/** Numbered pagination with a summary; keyboard friendly since every control is a real button. */
export const Pagination = forwardRef<HTMLElement, PaginationProps>(
  (
    {
      page,
      pageCount,
      onPageChange,
      siblings = 1,
      total,
      pageSize,
      labels: labelOverrides,
      disabled,
      className,
      ...props
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const range = paginationRange(page, pageCount, siblings);
    const from =
      total !== undefined && pageSize !== undefined
        ? Math.min(total, (page - 1) * pageSize + 1)
        : null;
    const to =
      total !== undefined && pageSize !== undefined ? Math.min(total, page * pageSize) : null;
    return (
      <nav
        ref={ref}
        aria-label={labels.navigation}
        className={cn('flex flex-wrap items-center justify-between gap-3', className)}
        {...props}
      >
        {from !== null && to !== null && total !== undefined ? (
          <p className="text-muted-foreground text-sm tabular-nums">
            {labels.summary(total === 0 ? 0 : from, to, total)}
          </p>
        ) : (
          <span />
        )}
        <ul className="flex items-center gap-1">
          <li>
            <Button
              variant="ghost"
              size="icon"
              aria-label={labels.previous}
              disabled={Boolean(disabled) || page <= 1}
              onClick={() => onPageChange(page - 1)}
            >
              <ChevronLeft />
            </Button>
          </li>
          {range.map((item, index) =>
            item === 'ellipsis' ? (
              <li
                key={`ellipsis-${index}`}
                aria-hidden="true"
                className="text-muted-foreground flex size-10 items-center justify-center"
              >
                <Ellipsis className="size-4" />
              </li>
            ) : (
              <li key={item}>
                <Button
                  variant={item === page ? 'default' : 'ghost'}
                  size="icon"
                  aria-label={labels.page(item)}
                  aria-current={item === page ? 'page' : undefined}
                  disabled={disabled}
                  onClick={() => onPageChange(item)}
                  className="tabular-nums"
                >
                  {item}
                </Button>
              </li>
            ),
          )}
          <li>
            <Button
              variant="ghost"
              size="icon"
              aria-label={labels.next}
              disabled={Boolean(disabled) || page >= pageCount}
              onClick={() => onPageChange(page + 1)}
            >
              <ChevronRight />
            </Button>
          </li>
        </ul>
      </nav>
    );
  },
);
Pagination.displayName = 'Pagination';

export interface LoadMoreLabels {
  loadMore: string;
  loading: string;
  summary: (loaded: number, total: number) => string;
  allLoaded: string;
}

const DEFAULT_LOAD_MORE_LABELS: LoadMoreLabels = {
  loadMore: 'Load more',
  loading: 'Loading…',
  summary: (loaded, total) => `Showing ${formatNumber(loaded)} of ${formatNumber(total)}`,
  allLoaded: 'You have reached the end',
};

export interface LoadMoreProps extends HTMLAttributes<HTMLDivElement> {
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
  loaded?: number | undefined;
  total?: number | undefined;
  /** Load automatically when the control scrolls into view. */
  auto?: boolean | undefined;
  labels?: Partial<LoadMoreLabels> | undefined;
  children?: ReactNode;
}

/** Cursor-pagination control. With `auto`, an IntersectionObserver triggers loads as the user scrolls. */
export const LoadMore = forwardRef<HTMLDivElement, LoadMoreProps>(
  (
    {
      hasMore,
      loading,
      onLoadMore,
      loaded,
      total,
      auto,
      labels: labelOverrides,
      className,
      ...props
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LOAD_MORE_LABELS, labelOverrides);
    const sentinelRef = useRef<HTMLDivElement>(null);
    const latest = useRef({ hasMore, loading, onLoadMore });

    useEffect(() => {
      latest.current = { hasMore, loading, onLoadMore };
    });

    useEffect(() => {
      const node = sentinelRef.current;
      if (!auto || !node || typeof IntersectionObserver === 'undefined') return undefined;
      const observer = new IntersectionObserver((entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        const state = latest.current;
        if (visible && state.hasMore && !state.loading) state.onLoadMore();
      });
      observer.observe(node);
      return () => observer.disconnect();
    }, [auto]);

    return (
      <div ref={ref} className={cn('flex flex-col items-center gap-2 py-4', className)} {...props}>
        {loaded !== undefined && total !== undefined ? (
          <p className="text-muted-foreground text-xs tabular-nums" aria-live="polite">
            {labels.summary(loaded, total)}
          </p>
        ) : null}
        {hasMore ? (
          <Button
            variant="outline"
            onClick={onLoadMore}
            loading={loading}
            loadingLabel={labels.loading}
          >
            {labels.loadMore}
          </Button>
        ) : (
          <p className="text-muted-foreground text-xs">{labels.allLoaded}</p>
        )}
        <div ref={sentinelRef} aria-hidden="true" className="h-px w-full" />
      </div>
    );
  },
);
LoadMore.displayName = 'LoadMore';
