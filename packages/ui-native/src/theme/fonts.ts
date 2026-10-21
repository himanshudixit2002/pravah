import { typography } from '@pravah/design-tokens';
import type { TextStyle } from 'react-native';

/**
 * Font family names the native theme expects. Loading the font files is the app's job (expo-font):
 * register each family under exactly these names so `fontFamily` resolves on both platforms.
 */
export const fonts = {
  sans: typography.fontFamily.nativeSans,
  display: typography.fontFamily.nativeDisplay,
  mono: typography.fontFamily.nativeMono,
} as const;

export type FontFamilyKey = keyof typeof fonts;

/** Numeric weights from the tokens, exposed as React Native `fontWeight` strings. */
export const fontWeights = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  extrabold: '800',
} as const satisfies Record<keyof typeof typography.fontWeight, TextStyle['fontWeight']>;

export type FontWeightKey = keyof typeof fontWeights;

/** Every family name the app must load before rendering themed text. */
export const requiredFontNames: readonly string[] = [fonts.sans, fonts.display, fonts.mono];

/** Builds a `TextStyle` for a token size, so code outside NativeWind (Skia labels, Animated text) matches the scale. */
export function fontStyle(
  family: FontFamilyKey,
  size: keyof typeof typography.fontSize,
  weight: FontWeightKey = 'regular',
): TextStyle {
  const scale = typography.fontSize[size];
  return {
    fontFamily: fonts[family],
    fontSize: scale.size,
    lineHeight: scale.lineHeight,
    letterSpacing: scale.letterSpacing,
    fontWeight: fontWeights[weight],
  };
}
