import { divideRounded } from '@pravah/kernel';

export type Direction = 'up' | 'down' | 'flat' | 'new';

/**
 * Change from `previous` to `current` in basis points (1% = 100 bp), rounded half away from
 * zero. With a zero baseline the percentage is undefined: `null` unless both are zero (0 bp).
 * A negative baseline (a net refund day) is compared by magnitude, so going from -100 to 0 is +100%.
 */
export function deltaBasisPoints(current: bigint, previous: bigint): bigint | null {
  if (previous === 0n) return current === 0n ? 0n : null;
  const magnitude = previous < 0n ? -previous : previous;
  return divideRounded((current - previous) * 10_000n, magnitude, 'HALF_UP');
}

/** How a KPI moved; `new` means it grew from nothing, where a percentage is meaningless. */
export function directionOf(current: bigint, previous: bigint): Direction {
  if (current === previous) return 'flat';
  if (previous === 0n && current > 0n) return 'new';
  return current > previous ? 'up' : 'down';
}

/** `part / whole` in basis points, `null` when the whole is zero. */
export function shareBasisPoints(part: bigint, whole: bigint): bigint | null {
  return whole === 0n ? null : divideRounded(part * 10_000n, whole, 'HALF_UP');
}
