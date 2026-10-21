import { spacing } from '@pravah/design-tokens';

export type ControlSize = 'sm' | 'md' | 'lg';

/**
 * Control heights in points, shared by Button, IconButton, Input and OtpInput. `sm` sits under
 * the 44pt touch target and gets hit slop; `lg` is 52pt, a step the spacing scale does not have
 * (…11, 12, 14…), so its class is an arbitrary value, not a `h-13` that would never compile.
 */
export const controlHeight: Record<ControlSize, number> = { sm: 36, md: 44, lg: 52 };

/** NativeWind classes for `controlHeight`: literals, so the Tailwind content scan sees them. */
export const controlHeightClass: Record<ControlSize, string> = {
  sm: 'h-9',
  md: 'h-11',
  lg: 'h-[52px]',
};

/** Square counterparts of `controlHeightClass` for icon buttons and cells. */
export const controlWidthClass: Record<ControlSize, string> = {
  sm: 'w-9',
  md: 'w-11',
  lg: 'w-[52px]',
};

/** Minimum touch target per platform guidance; smaller visuals get hit slop to reach it. */
export const MIN_TOUCH_TARGET = 44;

/** Hit slop that grows a `px`-point visual to the minimum target; `undefined` if none is needed. */
export function touchSlop(px: number, min = MIN_TOUCH_TARGET): number | undefined {
  return px < min ? (min - px) / 2 : undefined;
}

const SIZE_CLASS = /^(?:h|w|min-h|min-w|max-h|max-w|size)-(.+)$/;
const ARBITRARY_PX = /^\[(\d+(?:\.\d+)?)px\]$/;

/**
 * Pixel value of a sizing utility (`h-11`, `w-[52px]`); `null` for anything else: a step the
 * token spacing scale lacks (`h-13`), a non-px arbitrary value, or a different utility. NativeWind
 * drops unknown classes silently, which is how `h-13` once collapsed every lg control to its
 * content height; the sizes test pins each control class to its numeric height through this.
 */
export function sizeClassToPx(className: string): number | null {
  const match = SIZE_CLASS.exec(className);
  const value = match?.[1];
  if (value === undefined) return null;
  const arbitrary = ARBITRARY_PX.exec(value)?.[1];
  if (arbitrary !== undefined) return Number(arbitrary);
  if (!(value in spacing)) return null;
  return spacing[value as keyof typeof spacing];
}
