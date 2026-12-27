import { describe, expect, it } from 'vitest';
import {
  basisPointsToMultiplier,
  basisPointsToPercent,
  budgetUsedBasisPoints,
  minorToRupees,
  multiplierToBasisPoints,
  percentToBasisPoints,
  ratioBasisPoints,
  rupeesToMinor,
} from './format';

describe('growth formatting helpers', () => {
  it('converts basis points and percentages both ways', () => {
    expect(basisPointsToPercent(1250)).toBe('12.5');
    expect(basisPointsToPercent(1205)).toBe('12.05');
    expect(basisPointsToPercent(10_000)).toBe('100');
    expect(percentToBasisPoints('12.5')).toBe(1250);
    expect(percentToBasisPoints('0.01')).toBe(1);
    expect(percentToBasisPoints('12.345')).toBeNull();
    expect(percentToBasisPoints('ten')).toBeNull();
  });

  it('converts multipliers', () => {
    expect(basisPointsToMultiplier(20_000)).toBe('2');
    expect(basisPointsToMultiplier(25_000)).toBe('2.5');
    expect(basisPointsToMultiplier(10_001)).toBe('1.0001');
    expect(multiplierToBasisPoints('1.5')).toBe(15_000);
    expect(multiplierToBasisPoints('2')).toBe(20_000);
    expect(multiplierToBasisPoints('1.00001')).toBeNull();
  });

  it('converts rupee drafts to minor units without floating point', () => {
    expect(rupeesToMinor('1,500')).toBe('150000');
    expect(rupeesToMinor('₹ 99.5')).toBe('9950');
    expect(rupeesToMinor('0.07')).toBe('7');
    expect(rupeesToMinor('12.345')).toBeNull();
    expect(rupeesToMinor('')).toBeNull();
    expect(minorToRupees('150000')).toBe('1500');
    expect(minorToRupees('12345')).toBe('123.45');
    expect(minorToRupees('7')).toBe('0.07');
    expect(minorToRupees('x')).toBe('');
  });

  it('computes rates and budget use', () => {
    expect(ratioBasisPoints(1, 3)).toBe(3333);
    expect(ratioBasisPoints(5, 0)).toBe(0);
    expect(budgetUsedBasisPoints({ amount: '2500', currency: 'INR' }, { amount: '10000', currency: 'INR' })).toBe(2500);
    expect(budgetUsedBasisPoints({ amount: '20000', currency: 'INR' }, { amount: '10000', currency: 'INR' })).toBe(10_000);
    expect(budgetUsedBasisPoints({ amount: '1', currency: 'INR' }, null)).toBeNull();
  });
});
