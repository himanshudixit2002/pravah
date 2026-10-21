const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * A hex colour (`#rgb`, `#rrggbb` or an existing `#rrggbbaa`) with `alpha` (0-1) as an 8-digit
 * hex colour, so overlays derive from palette tokens instead of hand-written `rgba(...)` strings.
 * React Native and Skia both accept `#rrggbbaa`. Anything that is not a hex colour (a named
 * colour an app passed in) comes back unchanged, since no alpha can be derived from it.
 */
export function withAlpha(color: string, alpha: number): string {
  if (!HEX.test(color)) return color;
  let rgb = color.slice(1).toLowerCase();
  if (rgb.length <= 4) rgb = [...rgb].map((digit) => digit + digit).join('');
  rgb = rgb.slice(0, 6);
  const clamped = Math.min(1, Math.max(0, alpha));
  const channel = Math.round(clamped * 255)
    .toString(16)
    .padStart(2, '0');
  return `#${rgb}${channel}`;
}
