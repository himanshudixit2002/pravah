import {
  addMonths,
  eachDay,
  maxLocalDate,
  startOfMonth,
  startOfWeek,
  type LocalDate,
} from '../../domain/local-date';
import { type DayRange } from '../../domain/period';
import { type Ranking, type SeriesGranularity } from '../../domain/read-models';

/**
 * The bucket a day belongs to: the day itself, its ISO week (Monday), or its month. Weeks are
 * clipped to the range start so the first bucket is labelled with a day inside the range;
 * months always cover whole calendar months.
 */
export function bucketOf(
  day: LocalDate,
  granularity: SeriesGranularity,
  range: DayRange,
): LocalDate {
  switch (granularity) {
    case 'day':
      return day;
    case 'week':
      return maxLocalDate(startOfWeek(day), range.from);
    case 'month':
      return startOfMonth(day);
  }
}

/** Every bucket of the range in order, so empty days, weeks and months appear as zeros. */
export function bucketStarts(range: DayRange, granularity: SeriesGranularity): LocalDate[] {
  if (granularity === 'month') {
    const out: LocalDate[] = [];
    for (let month = startOfMonth(range.from); month <= range.to; month = addMonths(month, 1))
      out.push(month);
    return out;
  }
  const out: LocalDate[] = [];
  for (const day of eachDay(range.from, range.to)) {
    const bucket = bucketOf(day, granularity, range);
    if (out[out.length - 1] !== bucket) out.push(bucket);
  }
  return out;
}

export function compareBig(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Top `limit` by revenue (ties by id), with the total over every row for shares. */
export function rank<T extends { readonly revenue: bigint }>(
  items: readonly T[],
  idOf: (item: T) => string,
  limit: number,
): Ranking<T> {
  const total = items.reduce((acc, item) => acc + item.revenue, 0n);
  const sorted = [...items].sort(
    (a, b) => compareBig(b.revenue, a.revenue) || idOf(a).localeCompare(idOf(b)),
  );
  return { items: sorted.slice(0, limit), total };
}
