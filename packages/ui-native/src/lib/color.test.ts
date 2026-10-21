import { palette } from '@pravah/design-tokens';
import { describe, expect, it } from 'vitest';
import { withAlpha } from './color';

describe('withAlpha', () => {
  it('appends an alpha channel to six-digit hex', () => {
    expect(withAlpha(palette.stone[0], 0.5)).toBe('#ffffff80');
    expect(withAlpha(palette.stone[950], 0.5)).toBe('#0f0d0c80');
    expect(withAlpha('#FFFFFF', 0.12)).toBe('#ffffff1f');
  });

  it('expands short hex and replaces an existing alpha', () => {
    expect(withAlpha('#fff', 1)).toBe('#ffffffff');
    expect(withAlpha('#abcd', 0)).toBe('#aabbcc00');
    expect(withAlpha('#ffffff1f', 0.6)).toBe('#ffffff99');
  });

  it('clamps alpha and leaves non-hex colours alone', () => {
    expect(withAlpha('#000000', 2)).toBe('#000000ff');
    expect(withAlpha('#000000', -1)).toBe('#00000000');
    expect(withAlpha('tomato', 0.5)).toBe('tomato');
    expect(withAlpha('rgba(0,0,0,0.5)', 0.5)).toBe('rgba(0,0,0,0.5)');
    expect(withAlpha('#12345', 0.5)).toBe('#12345');
  });
});
