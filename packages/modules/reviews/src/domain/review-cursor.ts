import {
  decodeCursor,
  encodeCursor,
  err,
  isUuid,
  ok,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { ReviewErrors } from './errors';
import { REVIEW_SORTS, isRating, type ReviewSort } from './types';

/** The columns a listing orders by; every order ends in `(postedAt desc, id desc)` (unique). */
export interface SortKeys {
  readonly id: string;
  readonly postedAt: Date;
  readonly rating: number;
  readonly helpfulCount: number;
}

/** The position after which the next page starts, for one sort. */
export interface ReviewCursor {
  readonly sort: ReviewSort;
  readonly id: string;
  readonly postedAt: Date;
  /** Present for `highest` and `lowest`. */
  readonly rating: number | null;
  /** Present for `most_helpful`. */
  readonly helpfulCount: number | null;
}

interface WireCursor {
  readonly s: string;
  readonly i: string;
  readonly t: string;
  readonly r?: number | undefined;
  readonly h?: number | undefined;
}

export function cursorAfter(sort: ReviewSort, last: SortKeys): ReviewCursor {
  return {
    sort,
    id: last.id,
    postedAt: last.postedAt,
    rating: sort === 'highest' || sort === 'lowest' ? last.rating : null,
    helpfulCount: sort === 'most_helpful' ? last.helpfulCount : null,
  };
}

export function encodeReviewCursor(cursor: ReviewCursor): string {
  const wire: WireCursor = {
    s: cursor.sort,
    i: cursor.id,
    t: cursor.postedAt.toISOString(),
    ...(cursor.rating === null ? {} : { r: cursor.rating }),
    ...(cursor.helpfulCount === null ? {} : { h: cursor.helpfulCount }),
  };
  return encodeCursor(wire);
}

/**
 * Decodes an opaque cursor for `sort`. A cursor from another sort, a tampered one or one missing the
 * key its sort needs is refused instead of silently restarting the list.
 */
export function decodeReviewCursor(
  raw: string,
  sort: ReviewSort,
): Result<ReviewCursor, DomainError> {
  const wire = decodeCursor<Partial<WireCursor>>(raw);
  const invalid = err(ReviewErrors.CursorInvalid({ sort }));
  if (wire === null || typeof wire !== 'object') return invalid;
  if (wire.s !== sort || !(REVIEW_SORTS as readonly string[]).includes(wire.s)) return invalid;
  if (!isUuid(wire.i) || typeof wire.t !== 'string') return invalid;
  const postedAt = new Date(wire.t);
  if (Number.isNaN(postedAt.getTime())) return invalid;
  const needsRating = sort === 'highest' || sort === 'lowest';
  if (needsRating && !isRating(wire.r)) return invalid;
  const needsHelpful = sort === 'most_helpful';
  if (needsHelpful && !(Number.isInteger(wire.h) && (wire.h ?? -1) >= 0)) return invalid;
  return ok({
    sort,
    id: wire.i.toLowerCase(),
    postedAt,
    rating: needsRating ? (wire.r ?? null) : null,
    helpfulCount: needsHelpful ? (wire.h ?? null) : null,
  });
}

function newestFirst(a: SortKeys, b: SortKeys): number {
  const byTime = b.postedAt.getTime() - a.postedAt.getTime();
  if (byTime !== 0) return byTime;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** Comparator for a sort (negative: `a` comes first), matching the SQL `order by` of each listing. */
export function compareForSort(sort: ReviewSort): (a: SortKeys, b: SortKeys) => number {
  switch (sort) {
    case 'recent':
      return newestFirst;
    case 'highest':
      return (a, b) => b.rating - a.rating || newestFirst(a, b);
    case 'lowest':
      return (a, b) => a.rating - b.rating || newestFirst(a, b);
    case 'most_helpful':
      return (a, b) => b.helpfulCount - a.helpfulCount || newestFirst(a, b);
  }
}

/** True when `item` comes strictly after the cursor position in the cursor's sort. */
export function isAfterCursor(item: SortKeys, cursor: ReviewCursor): boolean {
  const anchor: SortKeys = {
    id: cursor.id,
    postedAt: cursor.postedAt,
    rating: cursor.rating ?? item.rating,
    helpfulCount: cursor.helpfulCount ?? item.helpfulCount,
  };
  return compareForSort(cursor.sort)(anchor, item) < 0;
}
