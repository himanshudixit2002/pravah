import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  EMPTY_HISTOGRAM,
  averageOf,
  emptySummary,
  histogramFrom,
  hundredthsFrom,
  recompute,
} from './rating-aggregate';
import { RATING_VALUES } from './types';

const ratings = fc.array(fc.integer({ min: 1, max: 5 }), { maxLength: 400 });
const nonEmptyRatings = fc.array(fc.integer({ min: 1, max: 5 }), { minLength: 1, maxLength: 400 });

/** Reference: exact rational half-up rounding with bigint, independent of the implementation. */
function referenceHundredths(values: readonly number[]): number {
  const sum = BigInt(values.reduce((a, b) => a + b, 0));
  const count = BigInt(values.length);
  const scaled = sum * 100n;
  const quotient = scaled / count;
  const remainder = scaled % count;
  return Number(remainder * 2n >= count ? quotient + 1n : quotient);
}

describe('recompute (property)', () => {
  it('keeps the average within [1, 5] for any non-empty set of ratings', () => {
    fc.assert(
      fc.property(nonEmptyRatings, (values) => {
        const summary = recompute(values);
        expect(summary.averageHundredths).not.toBeNull();
        expect(summary.averageHundredths ?? 0).toBeGreaterThanOrEqual(100);
        expect(summary.averageHundredths ?? 0).toBeLessThanOrEqual(500);
      }),
    );
  });

  it('builds a histogram that sums to the count', () => {
    fc.assert(
      fc.property(ratings, (values) => {
        const summary = recompute(values);
        const total = RATING_VALUES.reduce((acc, r) => acc + summary.histogram[r], 0);
        expect(total).toBe(summary.count);
        expect(summary.count).toBe(values.length);
        for (const r of RATING_VALUES) {
          expect(summary.histogram[r]).toBe(values.filter((v) => v === r).length);
        }
      }),
    );
  });

  it('rounds the average half up to two decimals, like Postgres round(numeric, 2)', () => {
    fc.assert(
      fc.property(nonEmptyRatings, (values) => {
        expect(recompute(values).averageHundredths).toBe(referenceHundredths(values));
      }),
    );
  });

  it('does not depend on the order of the reviews', () => {
    fc.assert(
      fc.property(ratings, fc.integer(), (values, seed) => {
        const shuffled = [...values].sort((a, b) => ((a * 31 + seed) % 7) - ((b * 31 + seed) % 7));
        expect(recompute(shuffled)).toEqual(recompute(values));
      }),
    );
  });

  it('never lowers the average when a five-star review arrives, never raises it for a one-star', () => {
    fc.assert(
      fc.property(nonEmptyRatings, (values) => {
        const base = recompute(values).averageHundredths ?? 0;
        expect(recompute([...values, 5]).averageHundredths ?? 0).toBeGreaterThanOrEqual(base);
        expect(recompute([...values, 1]).averageHundredths ?? 0).toBeLessThanOrEqual(base);
      }),
    );
  });
});

describe('recompute (examples)', () => {
  it('has no average without reviews', () => {
    expect(recompute([])).toEqual(emptySummary());
    expect(averageOf(recompute([]))).toBeNull();
  });

  it.each([
    [[5], 500, 5],
    [[4, 5], 450, 4.5],
    [[1, 1, 2], 133, 1.33],
    [[1, 1, 1, 1, 1, 1, 1, 2], 113, 1.13],
    [[5, 5, 4], 467, 4.67],
  ])('averages %j to %i hundredths', (values, hundredths, average) => {
    const summary = recompute(values);
    expect(summary.averageHundredths).toBe(hundredths);
    expect(averageOf(summary)).toBe(average);
  });

  it('refuses ratings outside 1..5 as a programming error', () => {
    expect(() => recompute([0])).toThrow(RangeError);
    expect(() => recompute([3.5])).toThrow(RangeError);
  });
});

describe('row parsing', () => {
  it.each([
    ['4.13', 413],
    ['4.1', 410],
    ['5', 500],
    [4.13, 413],
    [1, 100],
    [null, null],
  ] as const)('reads %s as %s hundredths', (value, expected) => {
    expect(hundredthsFrom(value)).toBe(expected);
  });

  it('refuses values that are not a 1-digit numeric(3,2)', () => {
    expect(() => hundredthsFrom('12.5')).toThrow(RangeError);
    expect(() => hundredthsFrom('abc')).toThrow(RangeError);
  });

  it('reads stored histograms and fills missing keys with zero', () => {
    expect(histogramFrom({ '5': 3, '1': 1 })).toEqual({ ...EMPTY_HISTOGRAM, 1: 1, 5: 3 });
  });
});
