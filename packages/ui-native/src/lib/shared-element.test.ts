import { describe, expect, it } from 'vitest';
import { shouldUseSharedTransition } from './shared-element';

describe('shouldUseSharedTransition', () => {
  it('uses the native transition only with a tag and the feature flag on', () => {
    expect(shouldUseSharedTransition('hero-42', true)).toBe(true);
  });

  it('falls back when the flag is off, even with a tag', () => {
    expect(shouldUseSharedTransition('hero-42', false)).toBe(false);
  });

  it('falls back without a usable tag', () => {
    expect(shouldUseSharedTransition(undefined, true)).toBe(false);
    expect(shouldUseSharedTransition('', true)).toBe(false);
  });
});
