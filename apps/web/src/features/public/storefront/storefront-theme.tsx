import { type ReactNode } from 'react';
import { type ThemePreset } from '../model/types';
import { STOREFRONT_THEME_ATTRIBUTE, themePresetCss } from './theme-presets';

/**
 * Applies a business's theme preset to everything inside (scoped CSS variables). The preset's CSS
 * is generated from the design tokens and hoisted into the head once per preset (`href` dedupes).
 */
export function StorefrontTheme({ preset, children }: { readonly preset: ThemePreset; readonly children: ReactNode }) {
  const scope = { [STOREFRONT_THEME_ATTRIBUTE]: preset };
  return (
    <div {...scope} className="flex flex-1 flex-col">
      <style href={`pravah-storefront-theme-${preset}`} precedence="default">
        {themePresetCss(preset)}
      </style>
      {children}
    </div>
  );
}
