/** Rating under a touch at `x` across a row of `count` stars of total `width`. */
export function ratingFromPosition(
  x: number,
  width: number,
  count: number,
  allowHalf = false,
): number {
  if (width <= 0 || count <= 0) return 0;
  const raw = (x / width) * count;
  const stepped = allowHalf ? Math.ceil(raw * 2) / 2 : Math.ceil(raw);
  return Math.min(count, Math.max(allowHalf ? 0.5 : 1, stepped));
}

/** Clamps and snaps a rating to whole or half stars. */
export function clampRating(value: number, count: number, allowHalf = false): number {
  const snapped = allowHalf ? Math.round(value * 2) / 2 : Math.round(value);
  return Math.min(count, Math.max(0, snapped));
}

/** Fill fraction (0, 0.5 or 1) of star `index` for `value`. */
export function starFill(index: number, value: number): number {
  const remainder = value - index;
  if (remainder >= 1) return 1;
  if (remainder >= 0.5) return 0.5;
  return 0;
}

/** Default screen-reader value, e.g. "3.5 of 5". Apps pass a localised formatter instead. */
export function ratingValueText(current: number, count: number): string {
  return `${current} of ${count}`;
}
