import { palette } from '@pravah/design-tokens';
import { describe, expect, it } from 'vitest';
import { THEME_PRESETS } from '../model/types';
import { themePresetCss } from './theme-presets';

/** WCAG relative luminance and contrast ratio of two hex colors. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

function declared(css: string, block: 'light' | 'dark'): Record<string, string> {
  const blocks = css.split('}').filter(Boolean);
  const body = (block === 'light' ? blocks[0] : blocks[1])?.split('{')[1] ?? '';
  return Object.fromEntries(body.split(';').map((pair) => pair.split(':') as [string, string]));
}

describe('storefront theme presets', () => {
  it('scopes every preset to its data attribute, with a dark variant', () => {
    for (const preset of THEME_PRESETS) {
      const css = themePresetCss(preset);
      expect(css.startsWith(`[data-storefront-theme="${preset}"]{`)).toBe(true);
      expect(css).toContain(`.dark [data-storefront-theme="${preset}"]{`);
    }
  });

  it('keeps the calm preset on the platform colors (only the hero gradient is set)', () => {
    const css = themePresetCss('calm');
    expect(css).not.toContain('--primary:');
    expect(css).toContain(`--storefront-hero-from:${palette.teal[700]}`);
  });

  it('uses token palette values only', () => {
    const allowed = new Set(Object.values(palette).flatMap((scale) => Object.values(scale) as string[]));
    for (const preset of THEME_PRESETS) {
      for (const value of themePresetCss(preset).match(/#[0-9a-f]{6}/gi) ?? []) {
        expect(allowed.has(value.toLowerCase()), `${preset}: ${value}`).toBe(true);
      }
    }
  });

  it('keeps text on primary and accent at AA contrast in both themes', () => {
    for (const preset of ['bold', 'festive', 'minimal'] as const) {
      for (const block of ['light', 'dark'] as const) {
        const vars = declared(themePresetCss(preset), block);
        expect(contrast(vars['--primary'] ?? '', vars['--primary-foreground'] ?? ''), `${preset} ${block} primary`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(vars['--accent'] ?? '', vars['--accent-foreground'] ?? ''), `${preset} ${block} accent`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
