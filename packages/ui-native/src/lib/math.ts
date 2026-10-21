/** Clamps `value` into `[min, max]`. Worklet-safe. */
export function clamp(value: number, min: number, max: number): number {
  'worklet';
  return value < min ? min : value > max ? max : value;
}

/** Linear interpolation between `from` and `to` by `t` in [0, 1]. Worklet-safe. */
export function lerp(from: number, to: number, t: number): number {
  'worklet';
  return from + (to - from) * t;
}

/** Rounds `value` to the nearest multiple of `step` (step must be positive). */
export function roundToStep(value: number, step: number): number {
  if (step <= 0) throw new RangeError('step must be positive');
  const inv = 1 / step;
  return Math.round(value * inv) / inv;
}

/** Degrees to radians. Worklet-safe. */
export function toRadians(degrees: number): number {
  'worklet';
  return (degrees * Math.PI) / 180;
}

/** Normalises any angle into `[0, 360)`. Worklet-safe. */
export function normalizeDegrees(degrees: number): number {
  'worklet';
  const r = degrees % 360;
  return r < 0 ? r + 360 : r;
}
