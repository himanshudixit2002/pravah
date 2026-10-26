import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  isWholeUnits,
  maxOf,
  minOf,
  shareOf,
  splitByQuantity,
  sumOf,
  unitCostOf,
  valueOf,
} from './scaled';

describe('scaled arithmetic', () => {
  it('values a scaled quantity at a unit cost with HALF_UP rounding', () => {
    expect(valueOf(6000n, 2500n)).toBe(15000n);
    expect(valueOf(101n, 500n)).toBe(51n);
    expect(valueOf(1n, 499n)).toBe(0n);
    expect(valueOf(0n, 9000n)).toBe(0n);
  });

  it('takes proportional shares that never exceed the whole and return it exactly', () => {
    expect(shareOf(100n, 1000n, 3000n)).toBe(33n);
    expect(shareOf(100n, 3000n, 3000n)).toBe(100n);
    expect(shareOf(100n, 5000n, 3000n)).toBe(100n);
    expect(shareOf(100n, 0n, 3000n)).toBe(0n);
    expect(shareOf(100n, 10n, 0n)).toBe(0n);
  });

  it('derives unit costs and refuses to divide by nothing', () => {
    expect(unitCostOf(15000n, 2500n)).toBe(6000n);
    expect(unitCostOf(100n, 3000n)).toBe(33n);
    expect(unitCostOf(100n, 0n)).toBe(0n);
  });

  it('splits by quantity without losing a paisa', () => {
    expect(splitByQuantity(100n, [1000n, 1000n, 1000n])).toEqual([33n, 34n, 33n]);
    expect(splitByQuantity(0n, [5n])).toEqual([0n]);
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10_000_000_000n }),
        fc.array(fc.bigInt({ min: 1n, max: 1_000_000n }), { minLength: 1, maxLength: 8 }),
        (total, parts) => {
          const shares = splitByQuantity(total, parts);
          expect(sumOf(shares)).toBe(total);
          expect(shares.every((s) => s >= 0n && s <= total)).toBe(true);
        },
      ),
    );
  });

  it('has small helpers for min, max and whole units', () => {
    expect(minOf(2n, 3n)).toBe(2n);
    expect(maxOf(2n, 3n)).toBe(3n);
    expect(isWholeUnits(3000n)).toBe(true);
    expect(isWholeUnits(2500n)).toBe(false);
  });
});
