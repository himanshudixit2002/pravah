import { describe, expect, it } from 'vitest';
import { shortcutKeys } from './keyboard';

describe('shortcutKeys', () => {
  it('renders platform glyphs for the platform passed in', () => {
    expect(shortcutKeys('mod+k', true)).toEqual(['⌘', 'K']);
    expect(shortcutKeys('mod+k', false)).toEqual(['Ctrl', 'K']);
    expect(shortcutKeys('alt+shift+enter', true)).toEqual(['⌥', '⇧', '↵']);
    expect(shortcutKeys('alt+shift+enter', false)).toEqual(['Alt', '⇧', '↵']);
  });

  it('defaults to the non-Apple glyphs outside Apple user agents', () => {
    expect(shortcutKeys('mod+s')).toEqual(['Ctrl', 'S']);
  });
});
