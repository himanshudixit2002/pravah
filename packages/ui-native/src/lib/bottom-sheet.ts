import { clamp } from './math';

/**
 * Snap points can be fractions of the available height (0 < p <= 1) or absolute pixel heights
 * (> 1). The result is ascending, de-duplicated and clamped to the container.
 */
export function resolveSnapHeights(
  snapPoints: readonly number[],
  containerHeight: number,
): number[] {
  const heights = snapPoints
    .map((p) => (p > 0 && p <= 1 ? p * containerHeight : p))
    .map((h) => clamp(Math.round(h), 0, containerHeight))
    .filter((h) => h > 0);
  const unique = [...new Set(heights)].sort((a, b) => a - b);
  return unique.length > 0 ? unique : [Math.round(containerHeight * 0.5)];
}

export const CLOSE_SNAP = -1;

export interface SnapResolutionInput {
  /** Visible sheet height at gesture end (px). */
  readonly visibleHeight: number;
  /** Vertical velocity at release, px/s; positive means the finger moved down. */
  readonly velocityY: number;
  /** Ascending snap heights (px). */
  readonly snapHeights: readonly number[];
  /** Velocity beyond which a downward fling closes from any position. Default 1800. */
  readonly closeVelocity?: number;
}

/**
 * Picks the snap index to settle on, or `CLOSE_SNAP` when the gesture should dismiss the sheet.
 * Velocity projects the release point ~120ms into the future so flicks feel physical.
 */
export function resolveSnapTarget(input: SnapResolutionInput): number {
  'worklet';
  const { visibleHeight, velocityY, snapHeights, closeVelocity = 1800 } = input;
  if (snapHeights.length === 0) return CLOSE_SNAP;
  const lowest = snapHeights[0] ?? 0;
  if (velocityY > closeVelocity) return CLOSE_SNAP;
  const projected = visibleHeight - velocityY * 0.12;
  if (projected < lowest * 0.5) return CLOSE_SNAP;
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < snapHeights.length; i += 1) {
    const d = Math.abs((snapHeights[i] ?? 0) - projected);
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  }
  return best;
}
