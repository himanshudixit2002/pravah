import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REVEAL_THRESHOLD,
  createScratchGrid,
  isRevealThresholdReached,
  markScratch,
  scratchedFraction,
} from './scratch';

describe('scratch threshold', () => {
  it('starts empty and rejects bad grids', () => {
    const grid = createScratchGrid(4, 2);
    expect(scratchedFraction(grid)).toBe(0);
    expect(() => createScratchGrid(0, 1)).toThrow(RangeError);
  });

  it('marks cells under the brush once', () => {
    const grid = createScratchGrid(4, 4);
    const added = markScratch(grid, 50, 50, 100, 100, 30);
    expect(added).toBeGreaterThan(0);
    expect(markScratch(grid, 50, 50, 100, 100, 30)).toBe(0);
    expect(scratchedFraction(grid)).toBe(added / 16);
  });

  it('reaches the threshold after covering enough of the card', () => {
    const grid = createScratchGrid(10, 10);
    for (let y = 5; y < 100; y += 10)
      for (let x = 5; x < 100; x += 10) markScratch(grid, x, y, 100, 100, 6);
    expect(scratchedFraction(grid)).toBe(1);
    expect(isRevealThresholdReached(scratchedFraction(grid))).toBe(true);
    expect(isRevealThresholdReached(DEFAULT_REVEAL_THRESHOLD - 0.01)).toBe(false);
    expect(isRevealThresholdReached(0.3, 0.25)).toBe(true);
  });

  it('ignores touches outside the card and zero-size cards', () => {
    const grid = createScratchGrid(4, 4);
    expect(markScratch(grid, -500, -500, 100, 100, 5)).toBe(0);
    expect(markScratch(grid, 10, 10, 0, 100, 5)).toBe(0);
  });
});
