import { divideRounded, formatUnscaled, parseDecimal, rescale, type RoundingMode } from './decimal';

/** Units of measure a product can be sold in. Add more by extending the list in one place. */
export const UNIT_CODES = [
  'pcs',
  'unit',
  'kg',
  'g',
  'l',
  'ml',
  'm',
  'cm',
  'sqft',
  'box',
  'dozen',
  'pack',
  'hr',
  'min',
  'day',
  'set',
  'pair',
] as const;
export type UnitCode = (typeof UNIT_CODES)[number];

export function isUnitCode(value: unknown): value is UnitCode {
  return typeof value === 'string' && (UNIT_CODES as readonly string[]).includes(value);
}

export class UnitMismatchError extends Error {
  constructor(left: UnitCode, right: UnitCode) {
    super(`Unit mismatch: ${left} vs ${right}`);
    this.name = 'UnitMismatchError';
  }
}

/**
 * A quantity with three fixed decimal places (1.5 kg, 0.250 l) and a unit. Integer-backed so stock levels
 * add up exactly.
 */
export class Quantity {
  static readonly SCALE = 3;
  private static readonly FACTOR = 1000n;

  private constructor(
    /** Value multiplied by 1000. */
    readonly scaled: bigint,
    readonly unit: UnitCode,
  ) {}

  static of(
    value: number | string | bigint,
    unit: UnitCode = 'pcs',
    mode: RoundingMode = 'HALF_UP',
  ): Quantity {
    const parsed = parseDecimal(value);
    if (!parsed) throw new RangeError(`Invalid quantity: ${String(value)}`);
    return new Quantity(rescale(parsed.unscaled, parsed.scale, Quantity.SCALE, mode), unit);
  }

  static fromScaled(scaled: bigint | number | string, unit: UnitCode): Quantity {
    return new Quantity(BigInt(scaled), unit);
  }

  static zero(unit: UnitCode = 'pcs'): Quantity {
    return new Quantity(0n, unit);
  }

  add(other: Quantity): Quantity {
    this.assertSameUnit(other);
    return new Quantity(this.scaled + other.scaled, this.unit);
  }

  subtract(other: Quantity): Quantity {
    this.assertSameUnit(other);
    return new Quantity(this.scaled - other.scaled, this.unit);
  }

  multiply(factor: number | string | bigint, mode: RoundingMode = 'HALF_UP'): Quantity {
    const parsed = parseDecimal(factor);
    if (!parsed) throw new RangeError(`Invalid factor: ${String(factor)}`);
    return new Quantity(
      divideRounded(this.scaled * parsed.unscaled, 10n ** BigInt(parsed.scale), mode),
      this.unit,
    );
  }

  negate(): Quantity {
    return new Quantity(-this.scaled, this.unit);
  }

  isZero(): boolean {
    return this.scaled === 0n;
  }

  isNegative(): boolean {
    return this.scaled < 0n;
  }

  isPositive(): boolean {
    return this.scaled > 0n;
  }

  isWhole(): boolean {
    return this.scaled % Quantity.FACTOR === 0n;
  }

  compare(other: Quantity): -1 | 0 | 1 {
    this.assertSameUnit(other);
    return this.scaled < other.scaled ? -1 : this.scaled > other.scaled ? 1 : 0;
  }

  equals(other: Quantity): boolean {
    return this.unit === other.unit && this.scaled === other.scaled;
  }

  /** Decimal string without trailing zeros: "1.5", "2". */
  toDecimalString(): string {
    return formatUnscaled(this.scaled, Quantity.SCALE).replace(/\.?0+$/, '');
  }

  /** Lossy; for display and charts only. */
  toNumber(): number {
    return Number(this.scaled) / Number(Quantity.FACTOR);
  }

  toString(): string {
    return `${this.toDecimalString()} ${this.unit}`;
  }

  toJSON(): { scaled: string; unit: UnitCode } {
    return { scaled: this.scaled.toString(), unit: this.unit };
  }

  private assertSameUnit(other: Quantity): void {
    if (this.unit !== other.unit) throw new UnitMismatchError(this.unit, other.unit);
  }
}
