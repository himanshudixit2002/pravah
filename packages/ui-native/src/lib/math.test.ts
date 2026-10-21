import { describe, expect, it } from 'vitest';
import { clamp, lerp, normalizeDegrees, roundToStep, toRadians } from './math';

describe('math', () => {
  it('clamps into range', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
    expect(clamp(2, 0, 3)).toBe(2);
  });
  it('interpolates', () => {
    expect(lerp(0, 10, 0.25)).toBe(2.5);
  });
  it('rounds to a step without float noise', () => {
    expect(roundToStep(0.3, 0.1)).toBe(0.3);
    expect(roundToStep(7, 5)).toBe(5);
    expect(() => roundToStep(1, 0)).toThrow(RangeError);
  });
  it('converts and normalises angles', () => {
    expect(toRadians(180)).toBeCloseTo(Math.PI);
    expect(normalizeDegrees(-30)).toBe(330);
    expect(normalizeDegrees(725)).toBe(5);
  });
});
