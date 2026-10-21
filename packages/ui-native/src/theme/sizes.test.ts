import { describe, expect, it } from 'vitest';
import {
  MIN_TOUCH_TARGET,
  controlHeight,
  controlHeightClass,
  controlWidthClass,
  sizeClassToPx,
  touchSlop,
} from './sizes';

describe('control sizes', () => {
  it('resolves token steps and arbitrary pixel values', () => {
    expect(sizeClassToPx('h-11')).toBe(44);
    expect(sizeClassToPx('w-0.5')).toBe(2);
    expect(sizeClassToPx('h-px')).toBe(1);
    expect(sizeClassToPx('min-h-14')).toBe(56);
    expect(sizeClassToPx('h-[52px]')).toBe(52);
    expect(sizeClassToPx('w-[22px]')).toBe(22);
  });

  it('rejects steps the spacing scale does not have', () => {
    expect(sizeClassToPx('h-13')).toBeNull();
    expect(sizeClassToPx('w-13')).toBeNull();
    expect(sizeClassToPx('h-13.5')).toBeNull();
    expect(sizeClassToPx('rounded-lg')).toBeNull();
    expect(sizeClassToPx('')).toBeNull();
  });

  it('keeps every control class in sync with its numeric height', () => {
    for (const size of ['sm', 'md', 'lg'] as const) {
      expect(sizeClassToPx(controlHeightClass[size])).toBe(controlHeight[size]);
      expect(sizeClassToPx(controlWidthClass[size])).toBe(controlHeight[size]);
    }
    expect(controlHeight.sm).toBeLessThan(controlHeight.md);
    expect(controlHeight.md).toBeLessThan(controlHeight.lg);
    expect(controlHeight.md).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
  });

  it('fills the touch target with hit slop only when needed', () => {
    expect(touchSlop(controlHeight.sm)).toBe(4);
    expect(touchSlop(controlHeight.md)).toBeUndefined();
    expect(touchSlop(controlHeight.lg)).toBeUndefined();
    expect(touchSlop(20, 48)).toBe(14);
  });
});
