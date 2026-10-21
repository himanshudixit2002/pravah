import { divideRounded, formatUnscaled } from '@pravah/kernel';
import { MAX_RATE_BASIS_POINTS, STANDARD_GST_RATES_BP } from './tax-types';

/**
 * A tax head's rate as an exact fraction of the taxable value: `numeratorBasisPoints / (10000 * divisor)`.
 * CGST and SGST are each half of the combined slab (`divisor` 2), IGST and cess take the whole rate.
 */
export interface HeadRate {
  readonly numeratorBasisPoints: bigint;
  readonly divisor: bigint;
}

export function headRate(numeratorBasisPoints: bigint, divisor = 1n): HeadRate {
  return { numeratorBasisPoints, divisor };
}

/** The rate in whole basis points for display and grouping; the 0.125% half of the 0.25% slab floors to 12. */
export function rateInBasisPoints(rate: HeadRate): bigint {
  return rate.numeratorBasisPoints / rate.divisor;
}

/**
 * The exact percent as a decimal string: 1800 bp -> '18', 25 bp halved -> '0.125'. Four decimals cover
 * every divisor in use; trailing zeros are dropped so the string is canonical and groups stably.
 */
export function ratePercentString(rate: HeadRate): string {
  const scaled = divideRounded(rate.numeratorBasisPoints * 100n, rate.divisor, 'HALF_UP');
  return formatUnscaled(scaled, 4).replace(/\.?0+$/, '');
}

/** Percent string for a plain basis-points rate: 500n -> '5'. */
export function basisPointsToPercent(basisPoints: bigint): string {
  return ratePercentString(headRate(basisPoints));
}

/** Applies the head rate to a minor-unit amount, rounding half up to the paisa. */
export function applyHeadRate(amountMinor: bigint, rate: HeadRate): bigint {
  return divideRounded(amountMinor * rate.numeratorBasisPoints, 10_000n * rate.divisor, 'HALF_UP');
}

export function isValidRateBasisPoints(value: bigint): boolean {
  return value >= 0n && value <= MAX_RATE_BASIS_POINTS;
}

export function isStandardGstRate(basisPoints: bigint): boolean {
  return STANDARD_GST_RATES_BP.includes(basisPoints);
}

/**
 * The standard slab closest to an observed effective rate (used when an event carries amounts but not
 * the rate). Ties resolve to the lower slab.
 */
export function nearestStandardGstRate(basisPoints: bigint): bigint {
  let best = STANDARD_GST_RATES_BP[0] ?? 0n;
  let bestDistance = -1n;
  for (const slab of STANDARD_GST_RATES_BP) {
    const distance = slab > basisPoints ? slab - basisPoints : basisPoints - slab;
    if (bestDistance < 0n || distance < bestDistance) {
      best = slab;
      bestDistance = distance;
    }
  }
  return best;
}

/** Effective combined rate implied by a tax amount over a taxable amount, in basis points (0 when untaxed). */
export function impliedRateBasisPoints(taxableMinor: bigint, taxMinor: bigint): bigint {
  if (taxableMinor <= 0n) return 0n;
  return divideRounded(taxMinor * 10_000n, taxableMinor, 'HALF_UP');
}
