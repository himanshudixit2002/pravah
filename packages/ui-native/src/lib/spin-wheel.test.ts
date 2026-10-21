import { describe, expect, it } from 'vitest';
import {
  boundaryCount,
  segmentCenterAngle,
  segmentIndexAtRotation,
  segmentSweep,
  targetRotation,
  wedgePath,
} from './spin-wheel';

describe('spin wheel', () => {
  it('computes sweep and centres', () => {
    expect(segmentSweep(8)).toBe(45);
    expect(segmentCenterAngle(0, 8)).toBe(22.5);
    expect(segmentCenterAngle(3, 8)).toBe(157.5);
    expect(() => segmentSweep(0)).toThrow(RangeError);
  });

  it('lands the target segment under the pointer after the minimum turns', () => {
    for (let count = 2; count <= 12; count += 1) {
      for (let target = 0; target < count; target += 1) {
        const rotation = targetRotation({
          segmentCount: count,
          targetIndex: target,
          currentRotation: 0,
        });
        expect(rotation).toBeGreaterThanOrEqual(5 * 360);
        expect(rotation).toBeLessThan(6 * 360);
        expect(segmentIndexAtRotation(rotation, count)).toBe(target);
      }
    }
  });

  it('continues from the current rotation and honours offsets within the segment', () => {
    const first = targetRotation({ segmentCount: 6, targetIndex: 2, currentRotation: 0 });
    const second = targetRotation({
      segmentCount: 6,
      targetIndex: 4,
      currentRotation: first,
      minTurns: 3,
    });
    expect(second).toBeGreaterThan(first + 3 * 360 - 1);
    expect(segmentIndexAtRotation(second, 6)).toBe(4);
    const edge = targetRotation({
      segmentCount: 6,
      targetIndex: 1,
      currentRotation: 0,
      offsetFraction: 0.49,
    });
    expect(segmentIndexAtRotation(edge, 6)).toBe(1);
  });

  it('rejects out-of-range targets', () => {
    expect(() => targetRotation({ segmentCount: 4, targetIndex: 4, currentRotation: 0 })).toThrow(
      RangeError,
    );
    expect(() => targetRotation({ segmentCount: 4, targetIndex: 1.5, currentRotation: 0 })).toThrow(
      RangeError,
    );
  });

  it('counts boundaries for haptic ticks and draws wedges', () => {
    expect(boundaryCount(0, 8)).toBe(0);
    expect(boundaryCount(44.9, 8)).toBe(0);
    expect(boundaryCount(45, 8)).toBe(1);
    expect(wedgePath(0, 4, 100)).toBe('M 100 100 L 100 0 A 100 100 0 0 1 200 100 Z');
    expect(wedgePath(0, 1, 50)).toContain('A 50 50 0 1 1');
  });
});
