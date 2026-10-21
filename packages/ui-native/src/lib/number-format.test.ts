import { describe, expect, it } from 'vitest';
import { formatCompact, formatCounter, groupDigits } from './number-format';

describe('number format', () => {
  it('groups digits in Indian and western styles', () => {
    expect(groupDigits('1234567', 'indian')).toBe('12,34,567');
    expect(groupDigits('1234567', 'western')).toBe('1,234,567');
    expect(groupDigits('123', 'indian')).toBe('123');
    expect(groupDigits('1234', 'indian')).toBe('1,234');
  });
  it('formats counters with prefix, suffix and fractions', () => {
    expect(formatCounter(123456.5, { fractionDigits: 2, prefix: '₹' })).toBe('₹1,23,456.50');
    expect(formatCounter(-1500, { grouping: 'western', suffix: '%' })).toBe('-1,500%');
    expect(formatCounter(0)).toBe('0');
  });
  it('compacts large numbers on the Indian scale', () => {
    expect(formatCompact(950)).toBe('950');
    expect(formatCompact(1500)).toBe('1.5K');
    expect(formatCompact(250000)).toBe('2.5L');
    expect(formatCompact(12000000)).toBe('1.2Cr');
    expect(formatCompact(-1500)).toBe('-1.5K');
  });
});
