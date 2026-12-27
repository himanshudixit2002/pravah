/** Suggested brand colours: Pravah teal and saffron first, then calm, print-friendly hues. */
export const BRAND_SWATCHES = [
  '#2A9684',
  '#FD7F10',
  '#4F46E5',
  '#E11D48',
  '#059669',
  '#D97706',
  '#0284C7',
  '#7C3AED',
] as const;

const HEX = /^#([0-9a-f]{6})$/i;

export function isHexColor(value: string): boolean {
  return HEX.test(value);
}

function channel(hex: string, offset: number): number {
  const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a `#RRGGBB` colour (0 black, 1 white). */
export function relativeLuminance(hex: string): number {
  const match = HEX.exec(hex);
  if (!match?.[1]) return 0;
  const digits = match[1];
  return 0.2126 * channel(digits, 0) + 0.7152 * channel(digits, 2) + 0.0722 * channel(digits, 4);
}

/** Text that stays readable on the brand colour: near-black on light colours, white on dark. */
export function readableTextOn(hex: string): '#1c1917' | '#ffffff' {
  const luminance = relativeLuminance(hex);
  const contrastWithWhite = 1.05 / (luminance + 0.05);
  const contrastWithBlack = (luminance + 0.05) / 0.05;
  return contrastWithBlack > contrastWithWhite ? '#1c1917' : '#ffffff';
}
