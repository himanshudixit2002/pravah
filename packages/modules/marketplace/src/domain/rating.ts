import { type OrganizationId } from '@pravah/kernel';

export const RATING_VALUES = [1, 2, 3, 4, 5] as const;
export type RatingValue = (typeof RATING_VALUES)[number];

export type RatingHistogram = Readonly<Record<'1' | '2' | '3' | '4' | '5', number>>;

/** Cached aggregate of the visible reviews of one subject (business or product). */
export interface RatingAggregate {
  readonly count: number;
  /** Average rounded half up to two decimals, as an integer number of hundredths (450 = 4.50). */
  readonly averageHundredths: number;
  readonly histogram: RatingHistogram;
}

export const EMPTY_RATING: RatingAggregate = {
  count: 0,
  averageHundredths: 0,
  histogram: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
};

export function isRatingValue(value: number): value is RatingValue {
  return Number.isInteger(value) && value >= 1 && value <= 5;
}

/**
 * The aggregate of a per-star histogram. Integer arithmetic only: `round(sum * 100 / count)` half
 * up, the same result as `round(sum::numeric / count, 2)` in the reviews trigger, so the average is
 * derived exactly instead of being parsed from a float.
 */
export function aggregateOf(histogram: RatingHistogram): RatingAggregate {
  let count = 0;
  let sum = 0;
  for (const value of RATING_VALUES) {
    const stars = histogram[String(value) as keyof RatingHistogram];
    count += stars;
    sum += stars * value;
  }
  if (count === 0) return EMPTY_RATING;
  const averageHundredths = Math.floor((2 * sum * 100 + count) / (2 * count));
  return {
    count,
    averageHundredths,
    histogram: {
      '1': histogram['1'],
      '2': histogram['2'],
      '3': histogram['3'],
      '4': histogram['4'],
      '5': histogram['5'],
    },
  };
}

/** The aggregate of individual ratings; values outside 1..5 are ignored. */
export function recomputeRating(ratings: readonly number[]): RatingAggregate {
  const histogram = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  for (const rating of ratings) {
    if (isRatingValue(rating)) histogram[String(rating) as keyof RatingHistogram] += 1;
  }
  return aggregateOf(histogram);
}

/** `4.5` for display and filters; derived from hundredths so no float noise creeps in. */
export function averageOf(aggregate: Pick<RatingAggregate, 'averageHundredths'>): number {
  return aggregate.averageHundredths / 100;
}

/** `"4.50"`, the `numeric(3,2)` text form. */
export function averageText(aggregate: Pick<RatingAggregate, 'averageHundredths'>): string {
  const whole = Math.floor(aggregate.averageHundredths / 100);
  const cents = aggregate.averageHundredths % 100;
  return `${whole}.${String(cents).padStart(2, '0')}`;
}

export type RatingSubjectType = 'business' | 'product';

/**
 * A subject's aggregate as reviews announces it (`RatingAggregateChanged`, appended by its
 * aggregate trigger after every post, edit, deletion or moderation). A business subject is the
 * organization itself.
 */
export interface RatingSnapshot {
  readonly organizationId: OrganizationId;
  readonly subjectType: RatingSubjectType;
  readonly subjectId: string;
  readonly aggregate: RatingAggregate;
  readonly changedAt: Date;
}

/**
 * Whether an announcement replaces the stored one. Redelivered or late-retried announcements are
 * older and are ignored; an equal time (several changes in one transaction) applies, so the last
 * one delivered wins.
 */
export function supersedes(
  incoming: Pick<RatingSnapshot, 'changedAt'>,
  stored: Pick<RatingSnapshot, 'changedAt'> | undefined,
): boolean {
  return stored === undefined || incoming.changedAt.getTime() >= stored.changedAt.getTime();
}
