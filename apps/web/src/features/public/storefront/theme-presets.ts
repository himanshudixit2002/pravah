import { palette } from '@pravah/design-tokens';
import { type ThemePreset } from '../model/types';

/**
 * Storefront theme presets (SPEC: "theme presets that stay inside the design system"). A preset
 * only re-points the semantic color variables (`--primary`, `--accent`, `--ring`) to other values
 * of the token palette inside the storefront, so every component keeps its states. `calm` is the
 * platform look and changes nothing. Pairs were chosen for AA contrast (4.5:1+) of the foreground
 * on its background in both themes.
 */
interface PresetColors {
  readonly primary: string;
  readonly primaryForeground: string;
  readonly accent: string;
  readonly accentForeground: string;
  readonly ring: string;
  readonly heroFrom: string;
  readonly heroTo: string;
}

const WHITE = palette.stone[0];
const INK = palette.stone[950];

const PRESETS: Readonly<Record<Exclude<ThemePreset, 'calm'>, { light: PresetColors; dark: PresetColors }>> = {
  bold: {
    light: {
      primary: palette.saffron[700],
      primaryForeground: WHITE,
      accent: palette.teal[600],
      accentForeground: WHITE,
      ring: palette.saffron[500],
      heroFrom: palette.saffron[800],
      heroTo: palette.saffron[600],
    },
    dark: {
      primary: palette.saffron[400],
      primaryForeground: INK,
      accent: palette.teal[400],
      accentForeground: INK,
      ring: palette.saffron[400],
      heroFrom: palette.saffron[900],
      heroTo: palette.saffron[700],
    },
  },
  festive: {
    light: {
      primary: palette.saffron[600],
      primaryForeground: INK,
      accent: palette.teal[500],
      accentForeground: INK,
      ring: palette.saffron[400],
      heroFrom: palette.saffron[500],
      heroTo: palette.teal[500],
    },
    dark: {
      primary: palette.saffron[400],
      primaryForeground: INK,
      accent: palette.teal[300],
      accentForeground: INK,
      ring: palette.saffron[400],
      heroFrom: palette.saffron[800],
      heroTo: palette.teal[800],
    },
  },
  minimal: {
    light: {
      primary: palette.stone[900],
      primaryForeground: WHITE,
      accent: palette.stone[600],
      accentForeground: WHITE,
      ring: palette.stone[500],
      heroFrom: palette.stone[800],
      heroTo: palette.stone[600],
    },
    dark: {
      primary: palette.stone[100],
      primaryForeground: INK,
      accent: palette.stone[300],
      accentForeground: INK,
      ring: palette.stone[400],
      heroFrom: palette.stone[800],
      heroTo: palette.stone[700],
    },
  },
};

/** The calm (default) hero uses the platform's brand gradient. */
const CALM_HERO = { light: [palette.teal[700], palette.teal[500]], dark: [palette.teal[900], palette.teal[700]] } as const;

export const STOREFRONT_THEME_ATTRIBUTE = 'data-storefront-theme';

function declarations(colors: PresetColors): string {
  return [
    `--primary:${colors.primary}`,
    `--primary-foreground:${colors.primaryForeground}`,
    `--accent:${colors.accent}`,
    `--accent-foreground:${colors.accentForeground}`,
    `--ring:${colors.ring}`,
    `--storefront-hero-from:${colors.heroFrom}`,
    `--storefront-hero-to:${colors.heroTo}`,
  ].join(';');
}

/**
 * The CSS for one preset, scoped to `[data-storefront-theme="<preset>"]` and its dark variant;
 * React hoists it into the head once per preset (`<style href precedence>`).
 */
export function themePresetCss(preset: ThemePreset): string {
  const scope = `[${STOREFRONT_THEME_ATTRIBUTE}="${preset}"]`;
  if (preset === 'calm') {
    return `${scope}{--storefront-hero-from:${CALM_HERO.light[0]};--storefront-hero-to:${CALM_HERO.light[1]}}.dark ${scope}{--storefront-hero-from:${CALM_HERO.dark[0]};--storefront-hero-to:${CALM_HERO.dark[1]}}`;
  }
  const colors = PRESETS[preset];
  return `${scope}{${declarations(colors.light)}}.dark ${scope}{${declarations(colors.dark)}}`;
}
