import { describe, expect, it } from 'vitest';
import { CLOSE_SNAP, resolveSnapHeights, resolveSnapTarget } from './bottom-sheet';

describe('bottom sheet snapping', () => {
  it('resolves fractions and pixels, sorted and clamped', () => {
    expect(resolveSnapHeights([0.9, 0.4, 300], 1000)).toEqual([300, 400, 900]);
    expect(resolveSnapHeights([2000], 800)).toEqual([800]);
    expect(resolveSnapHeights([], 800)).toEqual([400]);
    expect(resolveSnapHeights([0.5, 0.5], 800)).toEqual([400]);
  });

  it('picks the nearest snap when released gently', () => {
    const heights = [300, 600];
    expect(resolveSnapTarget({ visibleHeight: 350, velocityY: 0, snapHeights: heights })).toBe(0);
    expect(resolveSnapTarget({ visibleHeight: 500, velocityY: 0, snapHeights: heights })).toBe(1);
  });

  it('projects velocity into the decision', () => {
    const heights = [300, 600];
    expect(resolveSnapTarget({ visibleHeight: 350, velocityY: -2000, snapHeights: heights })).toBe(
      1,
    );
    expect(resolveSnapTarget({ visibleHeight: 550, velocityY: 1200, snapHeights: heights })).toBe(
      0,
    );
  });

  it('closes on a hard fling or when dragged most of the way down', () => {
    const heights = [300, 600];
    expect(resolveSnapTarget({ visibleHeight: 550, velocityY: 2500, snapHeights: heights })).toBe(
      CLOSE_SNAP,
    );
    expect(resolveSnapTarget({ visibleHeight: 100, velocityY: 0, snapHeights: heights })).toBe(
      CLOSE_SNAP,
    );
    expect(resolveSnapTarget({ visibleHeight: 100, velocityY: 0, snapHeights: [] })).toBe(
      CLOSE_SNAP,
    );
  });
});
