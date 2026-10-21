import { divideRounded, parseDecimal, rescale, formatUnscaled, type RoundingMode } from './decimal';

/**
 * A percentage stored as integer basis points (1 bp = 0.01%), so 18% is 1800 and 0.25% is 25.
 * Precise enough for every Indian GST slab and for loyalty multipliers; never a float.
 */
export class Percentage {
  static readonly SCALE = 2; // basis points have two fractional "percent" digits
  static readonly ZERO = new Percentage(0n);
  static readonly HUNDRED = new Percentage(10_000n);

  private constructor(readonly basisPoints: bigint) {}

  /** `Percentage.of(18)` is 18%, `Percentage.of('0.25')` is 0.25%. */
  static of(percent: number | string | bigint): Percentage {
    const parsed = parseDecimal(percent);
    if (!parsed) throw new RangeError(`Invalid percentage: ${String(percent)}`);
    if (parsed.scale > Percentage.SCALE) {
      throw new RangeError(
        `Percentage supports at most ${Percentage.SCALE} decimal places, got ${String(percent)}`,
      );
    }
    return new Percentage(rescale(parsed.unscaled, parsed.scale, Percentage.SCALE, 'HALF_UP'));
  }

  static fromBasisPoints(bp: bigint | number): Percentage {
    return new Percentage(BigInt(bp));
  }

  /** Applies the percentage to an integer amount: 18% of 10000 -> 1800. */
  applyTo(amount: bigint, mode: RoundingMode = 'HALF_UP'): bigint {
    return divideRounded(amount * this.basisPoints, 10_000n, mode);
  }

  add(other: Percentage): Percentage {
    return new Percentage(this.basisPoints + other.basisPoints);
  }

  subtract(other: Percentage): Percentage {
    return new Percentage(this.basisPoints - other.basisPoints);
  }

  isZero(): boolean {
    return this.basisPoints === 0n;
  }

  isNegative(): boolean {
    return this.basisPoints < 0n;
  }

  equals(other: Percentage): boolean {
    return this.basisPoints === other.basisPoints;
  }

  compare(other: Percentage): -1 | 0 | 1 {
    return this.basisPoints < other.basisPoints ? -1 : this.basisPoints > other.basisPoints ? 1 : 0;
  }

  /** "18%" or "0.25%". */
  toString(): string {
    return `${formatUnscaled(this.basisPoints, Percentage.SCALE).replace(/\.?0+$/, '')}%`;
  }

  /** Percent as a decimal string without the sign: "18", "0.25". */
  toDecimalString(): string {
    return formatUnscaled(this.basisPoints, Percentage.SCALE).replace(/\.?0+$/, '');
  }

  toJSON(): string {
    return this.basisPoints.toString();
  }

  static fromJSON(value: string | number | bigint): Percentage {
    return Percentage.fromBasisPoints(BigInt(value));
  }
}
