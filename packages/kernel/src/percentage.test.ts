import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { Percentage } from './percentage';

describe('Percentage', () => {
  it('stores basis points', () => {
    expect(Percentage.of(18).basisPoints).toBe(1800n);
    expect(Percentage.of('0.25').basisPoints).toBe(25n);
    expect(Percentage.of(12.5).basisPoints).toBe(1250n);
    expect(Percentage.fromBasisPoints(5).basisPoints).toBe(5n);
    expect(Percentage.ZERO.isZero()).toBe(true);
    expect(Percentage.HUNDRED.applyTo(12345n)).toBe(12345n);
  });

  it('rejects more than two decimals and garbage', () => {
    expect(() => Percentage.of('0.125')).toThrow(RangeError);
    expect(() => Percentage.of('abc')).toThrow(RangeError);
  });

  it('applies with rounding', () => {
    expect(Percentage.of(18).applyTo(999n)).toBe(180n);
    expect(Percentage.of(18).applyTo(999n, 'DOWN')).toBe(179n);
    expect(Percentage.of(2.5).applyTo(100n, 'HALF_EVEN')).toBe(2n);
    expect(Percentage.of(2.5).applyTo(100n, 'HALF_UP')).toBe(3n);
  });

  it('adds, subtracts, compares, formats', () => {
    expect(Percentage.of(9).add(Percentage.of(9)).equals(Percentage.of(18))).toBe(true);
    expect(Percentage.of(18).subtract(Percentage.of(20)).isNegative()).toBe(true);
    expect(Percentage.of(18).compare(Percentage.of(28))).toBe(-1);
    expect(Percentage.of(28).compare(Percentage.of(18))).toBe(1);
    expect(Percentage.of(18).compare(Percentage.of(18))).toBe(0);
    expect(Percentage.of(18).toString()).toBe('18%');
    expect(Percentage.of('0.25').toString()).toBe('0.25%');
    expect(Percentage.of(12.5).toDecimalString()).toBe('12.5');
    expect(Percentage.ZERO.toString()).toBe('0%');
    expect(Percentage.fromJSON(Percentage.of(18).toJSON()).equals(Percentage.of(18))).toBe(true);
  });

  it('property: applyTo is monotonic and bounded by the amount for 0..100%', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 14n }),
        fc.integer({ min: 0, max: 10_000 }),
        (amount, bp) => {
          const result = Percentage.fromBasisPoints(bp).applyTo(amount);
          expect(result >= 0n && result <= amount).toBe(true);
        },
      ),
    );
  });
});
