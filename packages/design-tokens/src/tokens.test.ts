import { describe, expect, it } from 'vitest';
import { generateTailwindPreset, generateThemeCss } from './generate';
import { nativeTheme } from './native-theme';
import { darkColors, lightColors, motion, tokens } from './tokens';

function relativeLuminance(hex: string): number {
  const c = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4]
    .map((i) => Number.parseInt(c.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrast(a: string, b: string): number {
  const [l1, l2] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return ((l1 ?? 0) + 0.05) / ((l2 ?? 0) + 0.05);
}

describe('design tokens', () => {
  it('meets WCAG AA contrast for text pairs in both themes', () => {
    for (const colors of [lightColors, darkColors]) {
      expect(contrast(colors.background, colors.foreground)).toBeGreaterThanOrEqual(7);
      expect(contrast(colors.card, colors.cardForeground)).toBeGreaterThanOrEqual(7);
      expect(contrast(colors.primary, colors.primaryForeground)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colors.destructive, colors.destructiveForeground)).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrast(colors.background, colors.mutedForeground)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('motion durations match the spec (150/250/400)', () => {
    expect(motion.duration.fast).toBe(150);
    expect(motion.duration.base).toBe(250);
    expect(motion.duration.slow).toBe(400);
  });

  it('generates css and preset with every semantic color', () => {
    const css = generateThemeCss();
    const preset = generateTailwindPreset();
    for (const key of ['primary', 'muted-foreground', 'sidebar-border', 'chart-1']) {
      expect(css).toContain(`--color-${key}`);
      expect(preset).toContain(`"${key}"`);
    }
    expect(css).toContain('.dark {');
    expect(css).toContain('--font-display');
    expect(nativeTheme('dark').colors.background).toBe(darkColors.background);
    expect(nativeTheme('light').colors.background).toBe(lightColors.background);
    expect(tokens.brand.name).toBe('Pravah');
  });
});
