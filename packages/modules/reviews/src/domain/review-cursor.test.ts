import fc from 'fast-check';
import { encodeCursor } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  compareForSort,
  cursorAfter,
  decodeReviewCursor,
  encodeReviewCursor,
  isAfterCursor,
  type SortKeys,
} from './review-cursor';
import { REVIEW_SORTS, type ReviewSort } from './types';

const base = Date.parse('2026-04-01T00:00:00.000Z');
const id = (n: number): string => `90000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const keys = fc.record({
  n: fc.integer({ min: 1, max: 5000 }),
  minutes: fc.integer({ min: 0, max: 20 }),
  rating: fc.integer({ min: 1, max: 5 }),
  helpfulCount: fc.integer({ min: 0, max: 4 }),
});

function toKeys(
  rows: readonly { n: number; minutes: number; rating: number; helpfulCount: number }[],
): SortKeys[] {
  const seen = new Set<number>();
  return rows
    .filter((r) => (seen.has(r.n) ? false : (seen.add(r.n), true)))
    .map((r) => ({
      id: id(r.n),
      postedAt: new Date(base + r.minutes * 60_000),
      rating: r.rating,
      helpfulCount: r.helpfulCount,
    }));
}

/** Pages through `items` the way the listings do: sort, take `limit + 1`, continue after the cursor. */
function pageAll(items: readonly SortKeys[], sort: ReviewSort, limit: number): SortKeys[] {
  const sorted = [...items].sort(compareForSort(sort));
  const out: SortKeys[] = [];
  let cursor: string | null = null;
  for (let guard = 0; guard < 1000; guard += 1) {
    const decoded = cursor === null ? null : decodeReviewCursor(cursor, sort);
    if (decoded !== null && !decoded.ok) throw new Error('cursor refused');
    const after = decoded === null ? sorted : sorted.filter((k) => isAfterCursor(k, decoded.value));
    const page = after.slice(0, limit + 1);
    const kept = page.slice(0, limit);
    out.push(...kept);
    const last = kept[kept.length - 1];
    if (page.length <= limit || last === undefined) return out;
    cursor = encodeReviewCursor(cursorAfter(sort, last));
  }
  throw new Error('pagination did not terminate');
}

describe('keyset pagination (property)', () => {
  it('visits every review exactly once, in order, for every sort and page size', () => {
    fc.assert(
      fc.property(
        fc.array(keys, { maxLength: 60 }),
        fc.constantFrom(...REVIEW_SORTS),
        fc.integer({ min: 1, max: 7 }),
        (rows, sort, limit) => {
          const items = toKeys(rows);
          const paged = pageAll(items, sort, limit);
          expect(paged.map((k) => k.id)).toEqual(
            [...items].sort(compareForSort(sort)).map((k) => k.id),
          );
        },
      ),
    );
  });
});

describe('orders', () => {
  const a: SortKeys = { id: id(1), postedAt: new Date(base), rating: 5, helpfulCount: 0 };
  const b: SortKeys = { id: id(2), postedAt: new Date(base + 1000), rating: 2, helpfulCount: 3 };
  const c: SortKeys = { id: id(3), postedAt: new Date(base + 1000), rating: 2, helpfulCount: 3 };

  it.each([
    ['recent', [c, b, a]],
    ['highest', [a, c, b]],
    ['lowest', [c, b, a]],
    ['most_helpful', [c, b, a]],
  ] as const)('%s', (sort, expected) => {
    expect([a, b, c].sort(compareForSort(sort)).map((k) => k.id)).toEqual(
      expected.map((k) => k.id),
    );
  });
});

describe('cursor codec', () => {
  const last: SortKeys = {
    id: id(7),
    postedAt: new Date('2026-04-02T10:11:12.345Z'),
    rating: 3,
    helpfulCount: 9,
  };

  it('round-trips each sort with only the keys it needs', () => {
    for (const sort of REVIEW_SORTS) {
      const cursor = cursorAfter(sort, last);
      expect(decodeReviewCursor(encodeReviewCursor(cursor), sort)).toEqual({
        ok: true,
        value: cursor,
      });
    }
    expect(cursorAfter('recent', last)).toMatchObject({ rating: null, helpfulCount: null });
    expect(cursorAfter('lowest', last)).toMatchObject({ rating: 3, helpfulCount: null });
    expect(cursorAfter('most_helpful', last)).toMatchObject({ rating: null, helpfulCount: 9 });
  });

  it('refuses a cursor made for another sort', () => {
    const recent = encodeReviewCursor(cursorAfter('recent', last));
    const decoded = decodeReviewCursor(recent, 'highest');
    expect(!decoded.ok && decoded.error.code).toBe('REVIEW_CURSOR_INVALID');
  });

  const t = '2026-04-02T00:00:00.000Z';
  it.each([
    ['garbage', 'recent', 'not base64 at all!'],
    ['non-object', 'recent', encodeCursor(42)],
    ['bad id', 'recent', encodeCursor({ s: 'recent', i: 'nope', t })],
    ['bad time', 'recent', encodeCursor({ s: 'recent', i: id(1), t: 'yesterday' })],
    ['missing rating', 'highest', encodeCursor({ s: 'highest', i: id(1), t })],
    ['bad rating', 'lowest', encodeCursor({ s: 'lowest', i: id(1), t, r: 9 })],
    ['missing count', 'most_helpful', encodeCursor({ s: 'most_helpful', i: id(1), t })],
    ['negative count', 'most_helpful', encodeCursor({ s: 'most_helpful', i: id(1), t, h: -1 })],
  ] as const)('refuses a %s cursor', (_label, sort, raw) => {
    const decoded = decodeReviewCursor(raw, sort);
    expect(!decoded.ok && decoded.error.code).toBe('REVIEW_CURSOR_INVALID');
  });
});
