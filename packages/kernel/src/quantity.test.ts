import { describe, expect, it } from 'vitest';
import { Quantity, UnitMismatchError, isUnitCode } from './quantity';

describe('Quantity', () => {
  it('creates with three decimals', () => {
    expect(Quantity.of(1.5, 'kg').scaled).toBe(1500n);
    expect(Quantity.of('0.2505', 'l').scaled).toBe(251n);
    expect(Quantity.of(3).toString()).toBe('3 pcs');
    expect(Quantity.fromScaled('1500', 'kg').toDecimalString()).toBe('1.5');
    expect(Quantity.zero('g').isZero()).toBe(true);
    expect(() => Quantity.of('x')).toThrow(RangeError);
  });

  it('does arithmetic', () => {
    expect(Quantity.of(1.5, 'kg').add(Quantity.of(0.5, 'kg')).toDecimalString()).toBe('2');
    expect(Quantity.of(1, 'kg').subtract(Quantity.of(1.25, 'kg')).isNegative()).toBe(true);
    expect(Quantity.of(2).multiply(3).toNumber()).toBe(6);
    expect(Quantity.of(2).multiply('1.5').toDecimalString()).toBe('3');
    expect(Quantity.of(2).negate().scaled).toBe(-2000n);
    expect(Quantity.of(2).isWhole()).toBe(true);
    expect(Quantity.of(2.5).isWhole()).toBe(false);
    expect(Quantity.of(2.5).isPositive()).toBe(true);
    expect(() => Quantity.of(1, 'kg').add(Quantity.of(1, 'g'))).toThrow(UnitMismatchError);
    expect(() => Quantity.of(1).multiply('bad')).toThrow(RangeError);
  });

  it('compares and serialises', () => {
    expect(Quantity.of(1).compare(Quantity.of(2))).toBe(-1);
    expect(Quantity.of(2).compare(Quantity.of(1))).toBe(1);
    expect(Quantity.of(2).compare(Quantity.of(2))).toBe(0);
    expect(Quantity.of(2).equals(Quantity.of(2))).toBe(true);
    expect(Quantity.of(2).equals(Quantity.of(2, 'kg'))).toBe(false);
    expect(JSON.parse(JSON.stringify(Quantity.of(1.5, 'kg')))).toEqual({
      scaled: '1500',
      unit: 'kg',
    });
    expect(isUnitCode('kg')).toBe(true);
    expect(isUnitCode('tonne')).toBe(false);
  });
});
