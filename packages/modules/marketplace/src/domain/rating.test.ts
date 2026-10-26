import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  EMPTY_RATING,
  aggregateOf,
  averageOf,
  averageText,
  isRatingValue,
  recomputeRating,
  supersedes,
} from './rating';

describe('recomputeRating', () => {
  it('averages to two decimals, half up, with a histogram', () => {
    const aggregate = recomputeRating([5, 4, 4]);
    expect(aggregate).toEqual({
      count: 3,
      averageHundredths: 433,
      histogram: { '1': 0, '2': 0, '3': 0, '4': 2, '5': 1 },
    });
    expect(averageText(aggregate)).toBe('4.33');
    expect(averageOf(aggregate)).toBe(4.33);
    // 4.125 rounds half up to 4.13, as round(avg, 2) does in SQL
    expect(recomputeRating([5, 4, 4, 4, 4, 4, 4, 4]).averageHundredths).toBe(413);
    expect(averageText(recomputeRating([5, 5]))).toBe('5.00');
  });

  it('ignores values outside 1..5 and is empty without ratings', () => {
    expect(recomputeRating([])).toEqual(EMPTY_RATING);
    expect(recomputeRating([0, 6, 2.5])).toEqual(EMPTY_RATING);
    expect(isRatingValue(3)).toBe(true);
    expect(isRatingValue(3.5)).toBe(false);
  });

  it('keeps the average within 1..5 and the histogram summing to the count', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 5 }), { minLength: 1, maxLength: 200 }),
        (r) => {
          const aggregate = recomputeRating(r);
          const total = Object.values(aggregate.histogram).reduce((a, b) => a + b, 0);
          expect(total).toBe(aggregate.count);
          expect(aggregate.averageHundredths).toBeGreaterThanOrEqual(100);
          expect(aggregate.averageHundredths).toBeLessThanOrEqual(500);
          const exact = (r.reduce((a, b) => a + b, 0) * 100) / r.length;
          expect(Math.abs(aggregate.averageHundredths - exact)).toBeLessThanOrEqual(0.5);
        },
      ),
    );
  });
});

describe('aggregateOf', () => {
  it('derives count and average from a histogram exactly', () => {
    expect(aggregateOf({ '1': 0, '2': 0, '3': 0, '4': 7, '5': 1 })).toEqual({
      count: 8,
      averageHundredths: 413,
      histogram: { '1': 0, '2': 0, '3': 0, '4': 7, '5': 1 },
    });
    expect(aggregateOf({ '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 })).toEqual(EMPTY_RATING);
  });

  it('agrees with recomputing the individual ratings', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 5 }), { maxLength: 200 }), (r) => {
        const aggregate = recomputeRating(r);
        expect(aggregateOf(aggregate.histogram)).toEqual(aggregate);
      }),
    );
  });
});

describe('supersedes', () => {
  const at = (iso: string) => ({ changedAt: new Date(iso) });

  it('lets newer and same-time announcements replace the stored one, never older ones', () => {
    expect(supersedes(at('2026-10-26T04:30:00.000Z'), undefined)).toBe(true);
    expect(supersedes(at('2026-10-26T04:31:00.000Z'), at('2026-10-26T04:30:00.000Z'))).toBe(true);
    expect(supersedes(at('2026-10-26T04:30:00.000Z'), at('2026-10-26T04:30:00.000Z'))).toBe(true);
    expect(supersedes(at('2026-10-26T04:29:59.999Z'), at('2026-10-26T04:30:00.000Z'))).toBe(false);
  });
});
