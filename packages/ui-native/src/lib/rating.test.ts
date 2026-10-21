import { describe, expect, it } from 'vitest';
import { clampRating, ratingFromPosition, ratingValueText, starFill } from './rating';

describe('rating', () => {
  it('maps touch position to stars', () => {
    expect(ratingFromPosition(10, 100, 5)).toBe(1);
    expect(ratingFromPosition(50, 100, 5)).toBe(3);
    expect(ratingFromPosition(99, 100, 5)).toBe(5);
    expect(ratingFromPosition(30, 100, 5, true)).toBe(1.5);
    expect(ratingFromPosition(0, 0, 5)).toBe(0);
  });
  it('clamps and snaps', () => {
    expect(clampRating(3.4, 5)).toBe(3);
    expect(clampRating(3.4, 5, true)).toBe(3.5);
    expect(clampRating(9, 5)).toBe(5);
  });
  it('computes star fill', () => {
    expect(starFill(0, 2.5)).toBe(1);
    expect(starFill(2, 2.5)).toBe(0.5);
    expect(starFill(3, 2.5)).toBe(0);
  });
  it('formats the default screen-reader value', () => {
    expect(ratingValueText(3, 5)).toBe('3 of 5');
    expect(ratingValueText(3.5, 5)).toBe('3.5 of 5');
    expect(ratingValueText(0, 10)).toBe('0 of 10');
  });
});
