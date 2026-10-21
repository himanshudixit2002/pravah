import { describe, expect, it } from 'vitest';
import { buildRevealSchedule, shuffleCandidate, shuffleIntervalMs } from './live-draw';

describe('live draw schedule', () => {
  it('counts down, shuffles, then reveals', () => {
    expect(
      buildRevealSchedule({ countdownFrom: 3, countdownStepMs: 1000, shuffleDurationMs: 2000 }),
    ).toEqual([
      { at: 0, phase: 'countdown', value: 3 },
      { at: 1000, phase: 'countdown', value: 2 },
      { at: 2000, phase: 'countdown', value: 1 },
      { at: 3000, phase: 'shuffle' },
      { at: 5000, phase: 'reveal' },
    ]);
  });
  it('skips the shuffle and countdown when asked', () => {
    expect(buildRevealSchedule({ countdownFrom: 0, shuffleDurationMs: 0 })).toEqual([
      { at: 0, phase: 'reveal' },
    ]);
  });
  it('shuffles through candidates without spoiling the winner', () => {
    const names = ['A', 'B', 'C'];
    expect(shuffleCandidate(names, 'B', 0)).toBe('A');
    expect(shuffleCandidate(names, 'B', 1)).toBe('C');
    expect(shuffleCandidate(names, 'B', 2)).toBe('A');
    expect(shuffleCandidate(['B'], 'B', 0)).toBe('B');
  });
  it('slows the shuffle towards the end', () => {
    expect(shuffleIntervalMs(0)).toBe(60);
    expect(shuffleIntervalMs(1)).toBe(280);
    expect(shuffleIntervalMs(0.5)).toBeLessThan(shuffleIntervalMs(1));
  });
});
