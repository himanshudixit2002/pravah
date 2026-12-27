import { describe, expect, it } from 'vitest';
import { histogramPercents, percentOff, ratingLabel, showsMrp } from './pricing-math';

const inr = (amount: string) => ({ amount, currency: 'INR' });

describe('percent off', () => {
  it('rounds the saving down to a whole percent', () => {
    expect(percentOff(inr('80000'), inr('100000'))).toBe(20);
    expect(percentOff(inr('66667'), inr('100000'))).toBe(33);
  });

  it('shows nothing without a real saving', () => {
    expect(percentOff(inr('100000'), inr('100000'))).toBeNull();
    expect(percentOff(inr('120000'), inr('100000'))).toBeNull();
    expect(percentOff(inr('99950'), inr('100000'))).toBeNull();
    expect(percentOff(inr('5000'), null)).toBeNull();
    expect(percentOff(inr('5000'), { amount: '9000', currency: 'USD' })).toBeNull();
  });

  it('decides whether the MRP is struck through', () => {
    expect(showsMrp(inr('80000'), inr('100000'))).toBe(true);
    expect(showsMrp(inr('100000'), inr('100000'))).toBe(false);
  });
});

describe('ratings', () => {
  it('labels averages with one decimal and hides empty ratings', () => {
    expect(ratingLabel(4.26, 12)).toBe('4.3');
    expect(ratingLabel(5, 1)).toBe('5.0');
    expect(ratingLabel(0, 0)).toBeNull();
  });

  it('turns a histogram into bars that add up to exactly 100', () => {
    const rows = histogramPercents([1, 1, 1, 0, 0]);
    expect(rows.map((row) => row.stars)).toEqual([5, 4, 3, 2, 1]);
    expect(rows.reduce((sum, row) => sum + row.percent, 0)).toBe(100);
    expect(rows.find((row) => row.stars === 5)?.percent).toBe(0);
  });

  it('keeps proportions for a typical spread', () => {
    const rows = histogramPercents([2, 3, 10, 35, 50]);
    expect(rows.map((row) => row.percent)).toEqual([50, 35, 10, 3, 2]);
  });

  it('shows empty bars when nobody rated', () => {
    expect(histogramPercents([0, 0, 0, 0, 0]).every((row) => row.percent === 0)).toBe(true);
  });
});
