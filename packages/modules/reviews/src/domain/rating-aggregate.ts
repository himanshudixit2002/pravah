import { RATING_VALUES, isRating, type Rating, type SubjectType } from './types';

/** Visible reviews per star rating. */
export type Histogram = Readonly<Record<Rating, number>>;

export const EMPTY_HISTOGRAM: Histogram = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

export interface RatingSummary {
  readonly count: number;
  /**
   * The average rating in hundredths (`413` is 4.13), rounded half up as Postgres `round(x, 2)`
   * does for `numeric(3,2)`; `null` while there are no visible reviews.
   */
  readonly averageHundredths: number | null;
  readonly histogram: Histogram;
}

/** The cached rating of one subject, kept current by the `reviews_refresh_aggregate` trigger. */
export interface RatingAggregate extends RatingSummary {
  readonly subjectType: SubjectType;
  readonly subjectId: string;
  readonly organizationId: string;
  readonly updatedAt: Date;
}

/**
 * Recomputes count, average and histogram from the ratings of the visible reviews. Integer
 * arithmetic only: `round(sum / count, 2)` half up is `floor((200 * sum + count) / (2 * count))`
 * hundredths, exact for any realistic count.
 */
export function recompute(ratings: readonly number[]): RatingSummary {
  const histogram: Record<Rating, number> = { ...EMPTY_HISTOGRAM };
  let sum = 0;
  for (const rating of ratings) {
    if (!isRating(rating)) throw new RangeError(`rating out of range: ${rating}`);
    histogram[rating] += 1;
    sum += rating;
  }
  const count = ratings.length;
  return {
    count,
    averageHundredths: count === 0 ? null : Math.floor((200 * sum + count) / (2 * count)),
    histogram,
  };
}

/** The average as a number with two decimals (4.13), or `null` without visible reviews. */
export function averageOf(summary: RatingSummary): number | null {
  return summary.averageHundredths === null ? null : summary.averageHundredths / 100;
}

/** Parses a `numeric(3,2)` value however the driver delivers it ("4.13" or 4.13) into hundredths. */
export function hundredthsFrom(value: number | string | null): number | null {
  if (value === null) return null;
  const text = typeof value === 'number' ? value.toFixed(2) : value.trim();
  const match = /^(\d)(?:\.(\d{1,2}))?$/.exec(text);
  if (match === null) throw new RangeError(`not a rating average: ${String(value)}`);
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? '0').padEnd(2, '0'));
  return whole * 100 + fraction;
}

/** Histogram as stored in jsonb (`{"1": 0, ..., "5": 3}`); missing keys count as zero. */
export function histogramFrom(raw: Readonly<Record<string, number>>): Histogram {
  const out: Record<Rating, number> = { ...EMPTY_HISTOGRAM };
  for (const rating of RATING_VALUES) out[rating] = raw[String(rating)] ?? 0;
  return out;
}

export function emptySummary(): RatingSummary {
  return { count: 0, averageHundredths: null, histogram: EMPTY_HISTOGRAM };
}
