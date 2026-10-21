import { normalizeDegrees } from './math';

export const FULL_TURN = 360;

/** Degrees covered by each segment. */
export function segmentSweep(segmentCount: number): number {
  'worklet';
  if (segmentCount <= 0) throw new RangeError('segmentCount must be positive');
  return FULL_TURN / segmentCount;
}

/**
 * Centre of segment `index` in wheel space, measured clockwise from the pointer (12 o'clock).
 * Segment 0 starts at the pointer and sweeps clockwise.
 */
export function segmentCenterAngle(index: number, segmentCount: number): number {
  const sweep = segmentSweep(segmentCount);
  return index * sweep + sweep / 2;
}

export interface TargetRotationInput {
  readonly segmentCount: number;
  /** Server-decided winning segment. */
  readonly targetIndex: number;
  /** Current absolute rotation in degrees (may exceed 360 after earlier spins). */
  readonly currentRotation: number;
  /** Full turns to add before settling, so the spin reads as a real spin. Default 5. */
  readonly minTurns?: number;
  /**
   * Where inside the segment to stop, as a fraction of the sweep in [-0.5, 0.5]. 0 is dead centre;
   * values near the edges are avoided automatically so the pointer never sits on a boundary.
   */
  readonly offsetFraction?: number;
}

/**
 * Absolute rotation (degrees, clockwise) that brings `targetIndex` under the pointer after at least
 * `minTurns` full turns. Deterministic: the same input always yields the same angle.
 */
export function targetRotation(input: TargetRotationInput): number {
  const { segmentCount, targetIndex, currentRotation, minTurns = 5, offsetFraction = 0 } = input;
  if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= segmentCount) {
    throw new RangeError(`targetIndex ${targetIndex} out of range for ${segmentCount} segments`);
  }
  if (minTurns < 0) throw new RangeError('minTurns must be non-negative');
  const sweep = segmentSweep(segmentCount);
  const safeOffset = Math.max(-0.4, Math.min(0.4, offsetFraction));
  const centre = segmentCenterAngle(targetIndex, segmentCount) + safeOffset * sweep;
  // The wheel rotates clockwise by R; a point at angle a lands at (a + R) mod 360.
  // We need a + R ≡ 0 (mod 360), so R ≡ -a.
  const desired = normalizeDegrees(-centre);
  const current = normalizeDegrees(currentRotation);
  const delta = normalizeDegrees(desired - current);
  return currentRotation + minTurns * FULL_TURN + delta;
}

/** Which segment sits under the pointer for a given absolute rotation. */
export function segmentIndexAtRotation(rotation: number, segmentCount: number): number {
  'worklet';
  const sweep = segmentSweep(segmentCount);
  const pointerInWheelSpace = normalizeDegrees(-rotation);
  return Math.floor(pointerInWheelSpace / sweep) % segmentCount;
}

/** Number of segment boundaries crossed so far; used for haptic ticks. Worklet-safe. */
export function boundaryCount(rotation: number, segmentCount: number): number {
  'worklet';
  return Math.floor(rotation / segmentSweep(segmentCount));
}

/** Builds a closed SVG wedge path for segment `index`, centred at (c, c) with radius r. */
export function wedgePath(index: number, segmentCount: number, radius: number): string {
  const sweep = segmentSweep(segmentCount);
  const start = ((index * sweep - 90) * Math.PI) / 180;
  const end = (((index + 1) * sweep - 90) * Math.PI) / 180;
  const c = radius;
  const x1 = c + radius * Math.cos(start);
  const y1 = c + radius * Math.sin(start);
  const x2 = c + radius * Math.cos(end);
  const y2 = c + radius * Math.sin(end);
  const largeArc = sweep > 180 ? 1 : 0;
  return `M ${c} ${c} L ${f(x1)} ${f(y1)} A ${radius} ${radius} 0 ${largeArc} 1 ${f(x2)} ${f(y2)} Z`;
}

function f(n: number): string {
  return Number(n.toFixed(3)).toString();
}
