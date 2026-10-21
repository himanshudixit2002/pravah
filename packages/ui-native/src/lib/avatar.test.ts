import { describe, expect, it } from 'vitest';
import { initials, stableBucket } from './avatar';

describe('avatar helpers', () => {
  it('builds initials', () => {
    expect(initials('Priya Sharma')).toBe('PS');
    expect(initials('priya')).toBe('P');
    expect(initials('  Anand Kumar Verma ')).toBe('AV');
    expect(initials('')).toBe('');
  });
  it('buckets stably', () => {
    expect(stableBucket('Priya', 6)).toBe(stableBucket('Priya', 6));
    expect(stableBucket('Priya', 6)).toBeLessThan(6);
    expect(() => stableBucket('x', 0)).toThrow(RangeError);
  });
});
