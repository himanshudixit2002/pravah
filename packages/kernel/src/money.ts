import { Currency, type CurrencyCode } from './currency';
import {
  absBig,
  divideRounded,
  formatUnscaled,
  groupDigits,
  parseDecimal,
  rescale,
  type RoundingMode,
} from './decimal';
import { type Percentage } from './percentage';

export interface MoneyJson {
  readonly amount: string;
  readonly currency: CurrencyCode;
}

export interface MoneyFormatOptions {
  /** BCP 47 locale. `en-IN` and `hi-IN` use Indian digit grouping (₹1,00,000). */
  readonly locale?: string;
  /** Show the ISO code instead of the symbol: "INR 1,00,000.00". */
  readonly codeInsteadOfSymbol?: boolean;
  /** Drop ".00" when the amount is whole. */
  readonly trimZeroFraction?: boolean;
}

export class CurrencyMismatchError extends Error {
  constructor(left: Currency, right: Currency) {
    super(`Currency mismatch: ${left.code} vs ${right.code}`);
    this.name = 'CurrencyMismatchError';
  }
}

/**
 * Money is an integer amount of minor units (paise) plus a currency. Immutable, exact, and every
 * operation that can lose precision takes an explicit rounding mode (default HALF_UP, i.e. half away from zero).
 */
export class Money {
  private constructor(
    readonly amount: bigint,
    readonly currency: Currency,
  ) {}

  /** From minor units (paise): `Money.of(12345, 'INR')` is ₹123.45. */
  static of(minorUnits: bigint | number | string, currency: Currency | CurrencyCode): Money {
    const cur = currency instanceof Currency ? currency : Currency.get(currency);
    if (typeof minorUnits === 'number' && !Number.isSafeInteger(minorUnits)) {
      throw new RangeError(`Minor units must be a safe integer, got ${minorUnits}`);
    }
    return new Money(BigInt(minorUnits), cur);
  }

  static zero(currency: Currency | CurrencyCode = 'INR'): Money {
    return Money.of(0n, currency);
  }

  /** From major units: `Money.fromMajor('123.45', 'INR')`. Extra precision is rounded with `mode`. */
  static fromMajor(
    major: string | number | bigint,
    currency: Currency | CurrencyCode,
    mode: RoundingMode = 'HALF_UP',
  ): Money {
    const cur = currency instanceof Currency ? currency : Currency.get(currency);
    const parsed = parseDecimal(major);
    if (!parsed) throw new RangeError(`Invalid amount: ${String(major)}`);
    return new Money(rescale(parsed.unscaled, parsed.scale, cur.minorUnits, mode), cur);
  }

  static fromJSON(json: MoneyJson): Money {
    if (!/^-?\d+$/.test(json.amount)) throw new RangeError(`Invalid money amount: ${json.amount}`);
    return new Money(BigInt(json.amount), Currency.get(json.currency));
  }

  static sum(items: readonly Money[], currency: Currency | CurrencyCode = 'INR'): Money {
    return items.reduce((acc, m) => acc.add(m), Money.zero(currency));
  }

  static min(a: Money, b: Money): Money {
    return a.lessThan(b) ? a : b;
  }

  static max(a: Money, b: Money): Money {
    return a.greaterThan(b) ? a : b;
  }

  isZero(): boolean {
    return this.amount === 0n;
  }

  isNegative(): boolean {
    return this.amount < 0n;
  }

  isPositive(): boolean {
    return this.amount > 0n;
  }

  add(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.amount + other.amount, this.currency);
  }

  subtract(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.amount - other.amount, this.currency);
  }

  negate(): Money {
    return new Money(-this.amount, this.currency);
  }

  abs(): Money {
    return new Money(absBig(this.amount), this.currency);
  }

  /** Multiplies by an exact rational `numerator / denominator` with rounding. */
  multiplyRational(numerator: bigint, denominator: bigint, mode: RoundingMode = 'HALF_UP'): Money {
    return new Money(divideRounded(this.amount * numerator, denominator, mode), this.currency);
  }

  /** Multiplies by a decimal factor such as 1.5 or "0.333". The factor is parsed exactly, never as a float. */
  multiply(factor: number | string | bigint, mode: RoundingMode = 'HALF_UP'): Money {
    const parsed = parseDecimal(factor);
    if (!parsed) throw new RangeError(`Invalid factor: ${String(factor)}`);
    return this.multiplyRational(parsed.unscaled, 10n ** BigInt(parsed.scale), mode);
  }

  divide(divisor: number | string | bigint, mode: RoundingMode = 'HALF_UP'): Money {
    const parsed = parseDecimal(divisor);
    if (!parsed || parsed.unscaled === 0n)
      throw new RangeError(`Invalid divisor: ${String(divisor)}`);
    return this.multiplyRational(10n ** BigInt(parsed.scale), parsed.unscaled, mode);
  }

  /** `price.percentage(Percentage.of(18))` is the 18% GST amount. */
  percentage(p: Percentage, mode: RoundingMode = 'HALF_UP'): Money {
    return new Money(p.applyTo(this.amount, mode), this.currency);
  }

  /**
   * Splits the amount by integer ratios without losing a single paisa (largest-remainder method).
   * `Money.of(100,'INR').allocate([1,1,1])` -> [34, 33, 33].
   */
  allocate(ratios: readonly number[]): Money[] {
    if (ratios.length === 0) throw new RangeError('allocate needs at least one ratio');
    if (ratios.some((r) => !Number.isInteger(r) || r < 0))
      throw new RangeError('Ratios must be non-negative integers');
    const total = ratios.reduce((a, b) => a + b, 0);
    if (total === 0) throw new RangeError('Ratios must not all be zero');
    const bigTotal = BigInt(total);
    const shares = ratios.map((r) => (this.amount * BigInt(r)) / bigTotal);
    let remainder = this.amount - shares.reduce((a, b) => a + b, 0n);
    const step = remainder < 0n ? -1n : 1n;
    for (let i = 0; remainder !== 0n; i = (i + 1) % ratios.length) {
      if ((ratios[i] ?? 0) === 0) continue;
      shares[i] = (shares[i] ?? 0n) + step;
      remainder -= step;
    }
    return shares.map((s) => new Money(s, this.currency));
  }

  /** Splits into `parts` equal shares, first shares carry the remainder. */
  split(parts: number): Money[] {
    if (!Number.isInteger(parts) || parts <= 0)
      throw new RangeError('parts must be a positive integer');
    return this.allocate(Array.from({ length: parts }, () => 1));
  }

  /** Rounds to a multiple of the given minor-unit step (e.g. nearest rupee = 100 paise). */
  roundToStep(stepMinorUnits: bigint, mode: RoundingMode = 'HALF_UP'): Money {
    if (stepMinorUnits <= 0n) throw new RangeError('step must be positive');
    return new Money(
      divideRounded(this.amount, stepMinorUnits, mode) * stepMinorUnits,
      this.currency,
    );
  }

  /** Rounds to the nearest whole major unit (Indian invoices are rounded to the rupee). */
  roundToMajor(mode: RoundingMode = 'HALF_UP'): Money {
    return this.roundToStep(this.currency.minorUnitFactor, mode);
  }

  compare(other: Money): -1 | 0 | 1 {
    this.assertSameCurrency(other);
    return this.amount < other.amount ? -1 : this.amount > other.amount ? 1 : 0;
  }

  equals(other: Money): boolean {
    return this.currency.equals(other.currency) && this.amount === other.amount;
  }

  lessThan(other: Money): boolean {
    return this.compare(other) < 0;
  }

  lessThanOrEqual(other: Money): boolean {
    return this.compare(other) <= 0;
  }

  greaterThan(other: Money): boolean {
    return this.compare(other) > 0;
  }

  greaterThanOrEqual(other: Money): boolean {
    return this.compare(other) >= 0;
  }

  /** "123.45" (no symbol, no grouping): the canonical string for storage and APIs. */
  toMajorString(): string {
    return formatUnscaled(this.amount, this.currency.minorUnits);
  }

  toJSON(): MoneyJson {
    return { amount: this.amount.toString(), currency: this.currency.code };
  }

  /**
   * Locale-aware display. Indian locales use lakh/crore grouping: ₹1,00,000.00.
   * Deterministic in every JavaScript engine because grouping is computed by hand.
   */
  format(options: MoneyFormatOptions = {}): string {
    const locale = options.locale ?? 'en-IN';
    const style = /^(en|hi|bn|ta|te|mr|gu|kn|ml|pa|or)-IN$/i.test(locale) ? 'indian' : 'western';
    const negative = this.amount < 0n;
    const digits = formatUnscaled(absBig(this.amount), this.currency.minorUnits);
    const [intPart = '0', fracPart] = digits.split('.');
    const grouped = groupDigits(intPart, style);
    const showFraction =
      fracPart !== undefined && !(options.trimZeroFraction && /^0+$/.test(fracPart));
    const number = showFraction ? `${grouped}.${fracPart}` : grouped;
    const prefix = options.codeInsteadOfSymbol ? `${this.currency.code} ` : this.currency.symbol;
    return `${negative ? '-' : ''}${prefix}${number}`;
  }

  toString(): string {
    return `${this.currency.code} ${this.toMajorString()}`;
  }

  private assertSameCurrency(other: Money): void {
    if (!this.currency.equals(other.currency))
      throw new CurrencyMismatchError(this.currency, other.currency);
  }
}
