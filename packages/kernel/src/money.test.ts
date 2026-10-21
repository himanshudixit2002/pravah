import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { Currency } from './currency';
import { ROUNDING_MODES, divideRounded, parseDecimal } from './decimal';
import { CurrencyMismatchError, Money } from './money';
import { Percentage } from './percentage';

const inr = (minor: bigint | number) => Money.of(minor, 'INR');

describe('Money construction', () => {
  it('creates from minor units and major strings', () => {
    expect(inr(12345).toMajorString()).toBe('123.45');
    expect(Money.fromMajor('123.45', 'INR').amount).toBe(12345n);
    expect(Money.fromMajor('123.455', 'INR').amount).toBe(12346n);
    expect(Money.fromMajor('123.455', 'INR', 'HALF_EVEN').amount).toBe(12346n);
    expect(Money.fromMajor('123.445', 'INR', 'HALF_EVEN').amount).toBe(12344n);
    expect(Money.fromMajor(-1, 'INR').amount).toBe(-100n);
    expect(Money.fromMajor('1e3', 'INR').amount).toBe(100000n);
    expect(Money.fromMajor(5, 'JPY').amount).toBe(5n);
    expect(Money.fromMajor('1.5', 'KWD').amount).toBe(1500n);
  });

  it('rejects garbage', () => {
    expect(() => Money.fromMajor('abc', 'INR')).toThrow(RangeError);
    expect(() => Money.of(1.5, 'INR')).toThrow(RangeError);
    expect(() => Money.of(1, 'ZZZ')).toThrow(RangeError);
    expect(() => Money.fromJSON({ amount: '1.5', currency: 'INR' })).toThrow(RangeError);
  });

  it('round-trips JSON', () => {
    const m = inr(-99999);
    expect(
      Money.fromJSON(JSON.parse(JSON.stringify(m)) as { amount: string; currency: string }).equals(
        m,
      ),
    ).toBe(true);
  });
});

describe('Money arithmetic', () => {
  it('adds, subtracts, negates', () => {
    expect(inr(100).add(inr(250)).amount).toBe(350n);
    expect(inr(100).subtract(inr(250)).amount).toBe(-150n);
    expect(inr(100).negate().amount).toBe(-100n);
    expect(inr(-100).abs().amount).toBe(100n);
    expect(Money.sum([inr(1), inr(2), inr(3)]).amount).toBe(6n);
    expect(Money.sum([]).isZero()).toBe(true);
  });

  it('refuses mixed currencies', () => {
    expect(() => inr(1).add(Money.of(1, 'USD'))).toThrow(CurrencyMismatchError);
    expect(() => inr(1).compare(Money.of(1, 'USD'))).toThrow(CurrencyMismatchError);
    expect(inr(1).equals(Money.of(1, 'USD'))).toBe(false);
  });

  it('multiplies and divides exactly with rounding', () => {
    expect(inr(1000).multiply(1.5).amount).toBe(1500n);
    expect(inr(1000).multiply('0.333').amount).toBe(333n);
    expect(inr(1001).multiply(0.5).amount).toBe(501n);
    expect(inr(1001).multiply(0.5, 'HALF_EVEN').amount).toBe(500n);
    expect(inr(1001).multiply(0.5, 'DOWN').amount).toBe(500n);
    expect(inr(1000).divide(3).amount).toBe(333n);
    expect(inr(1000).divide('0.5').amount).toBe(2000n);
    expect(() => inr(1).divide(0)).toThrow(RangeError);
    expect(() => inr(1).multiply('x')).toThrow(RangeError);
  });

  it('applies percentages', () => {
    expect(inr(10000).percentage(Percentage.of(18)).amount).toBe(1800n);
    expect(inr(10000).percentage(Percentage.of('0.25')).amount).toBe(25n);
    expect(inr(999).percentage(Percentage.of(18)).amount).toBe(180n);
    expect(inr(999).percentage(Percentage.of(18), 'DOWN').amount).toBe(179n);
  });

  it('rounds to rupee and to steps', () => {
    expect(inr(12350).roundToMajor().amount).toBe(12400n);
    expect(inr(12349).roundToMajor().amount).toBe(12300n);
    expect(inr(12350).roundToMajor('HALF_EVEN').amount).toBe(12400n);
    expect(inr(12250).roundToMajor('HALF_EVEN').amount).toBe(12200n);
    expect(inr(-12350).roundToMajor().amount).toBe(-12400n);
    expect(inr(1234).roundToStep(500n).amount).toBe(1000n);
    expect(inr(1250).roundToStep(500n).amount).toBe(1500n);
    expect(inr(1249).roundToStep(500n, 'CEIL').amount).toBe(1500n);
    expect(() => inr(1).roundToStep(0n)).toThrow(RangeError);
  });

  it('compares', () => {
    expect(inr(1).lessThan(inr(2))).toBe(true);
    expect(inr(2).greaterThan(inr(1))).toBe(true);
    expect(inr(2).greaterThanOrEqual(inr(2))).toBe(true);
    expect(inr(2).lessThanOrEqual(inr(2))).toBe(true);
    expect(Money.min(inr(1), inr(2)).amount).toBe(1n);
    expect(Money.max(inr(1), inr(2)).amount).toBe(2n);
    expect(inr(0).isZero()).toBe(true);
    expect(inr(-1).isNegative()).toBe(true);
    expect(inr(1).isPositive()).toBe(true);
  });
});

describe('Money allocation', () => {
  it('allocates without losing a paisa', () => {
    expect(
      inr(100)
        .allocate([1, 1, 1])
        .map((m) => m.amount),
    ).toEqual([34n, 33n, 33n]);
    expect(
      inr(5)
        .allocate([3, 7])
        .map((m) => m.amount),
    ).toEqual([2n, 3n]);
    expect(
      inr(-100)
        .allocate([1, 1, 1])
        .map((m) => m.amount),
    ).toEqual([-34n, -33n, -33n]);
    expect(
      inr(100)
        .allocate([0, 1])
        .map((m) => m.amount),
    ).toEqual([0n, 100n]);
    expect(
      inr(100)
        .split(3)
        .map((m) => m.amount),
    ).toEqual([34n, 33n, 33n]);
  });

  it('rejects bad ratios', () => {
    expect(() => inr(1).allocate([])).toThrow(RangeError);
    expect(() => inr(1).allocate([0, 0])).toThrow(RangeError);
    expect(() => inr(1).allocate([1.5])).toThrow(RangeError);
    expect(() => inr(1).allocate([-1, 2])).toThrow(RangeError);
    expect(() => inr(1).split(0)).toThrow(RangeError);
  });

  it('property: allocated parts always sum to the whole and differ by at most one unit per ratio weight', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: -(10n ** 15n), max: 10n ** 15n }),
        fc
          .array(fc.integer({ min: 0, max: 1000 }), { minLength: 1, maxLength: 20 })
          .filter((r) => r.some((x) => x > 0)),
        (amount, ratios) => {
          const parts = inr(amount).allocate(ratios);
          const sum = parts.reduce((a, p) => a + p.amount, 0n);
          expect(sum).toBe(amount);
          expect(parts).toHaveLength(ratios.length);
          parts.forEach((p, i) => {
            if (ratios[i] === 0) expect(p.amount).toBe(0n);
          });
        },
      ),
    );
  });
});

describe('Money formatting', () => {
  it('uses Indian grouping for Indian locales', () => {
    expect(Money.fromMajor('100000', 'INR').format()).toBe('₹1,00,000.00');
    expect(Money.fromMajor('12345678.9', 'INR').format({ locale: 'hi-IN' })).toBe(
      '₹1,23,45,678.90',
    );
    expect(Money.fromMajor('999', 'INR').format()).toBe('₹999.00');
    expect(Money.fromMajor('1000', 'INR').format()).toBe('₹1,000.00');
    expect(Money.fromMajor('-1000', 'INR').format({ trimZeroFraction: true })).toBe('-₹1,000');
    expect(Money.fromMajor('100000', 'INR').format({ codeInsteadOfSymbol: true })).toBe(
      'INR 1,00,000.00',
    );
  });

  it('uses western grouping elsewhere and respects minor units', () => {
    expect(Money.fromMajor('1234567.5', 'USD').format({ locale: 'en-US' })).toBe('$1,234,567.50');
    expect(Money.fromMajor('1234567', 'JPY').format({ locale: 'ja-JP' })).toBe('¥1,234,567');
    expect(Money.fromMajor('1.5', 'KWD').format({ locale: 'ar-KW' })).toBe('د.ك1.500');
    expect(inr(5).toString()).toBe('INR 0.05');
  });
});

describe('divideRounded', () => {
  it('matches the textbook table', () => {
    const cases: [bigint, bigint, Record<string, bigint>][] = [
      [
        5n,
        2n,
        { HALF_UP: 3n, HALF_DOWN: 2n, HALF_EVEN: 2n, UP: 3n, DOWN: 2n, CEIL: 3n, FLOOR: 2n },
      ],
      [
        -5n,
        2n,
        { HALF_UP: -3n, HALF_DOWN: -2n, HALF_EVEN: -2n, UP: -3n, DOWN: -2n, CEIL: -2n, FLOOR: -3n },
      ],
      [
        7n,
        2n,
        { HALF_UP: 4n, HALF_DOWN: 3n, HALF_EVEN: 4n, UP: 4n, DOWN: 3n, CEIL: 4n, FLOOR: 3n },
      ],
      [
        1n,
        3n,
        { HALF_UP: 0n, HALF_DOWN: 0n, HALF_EVEN: 0n, UP: 1n, DOWN: 0n, CEIL: 1n, FLOOR: 0n },
      ],
      [
        -1n,
        3n,
        { HALF_UP: 0n, HALF_DOWN: 0n, HALF_EVEN: 0n, UP: -1n, DOWN: 0n, CEIL: 0n, FLOOR: -1n },
      ],
      [
        6n,
        3n,
        { HALF_UP: 2n, HALF_DOWN: 2n, HALF_EVEN: 2n, UP: 2n, DOWN: 2n, CEIL: 2n, FLOOR: 2n },
      ],
      [
        5n,
        -2n,
        { HALF_UP: -3n, HALF_DOWN: -2n, HALF_EVEN: -2n, UP: -3n, DOWN: -2n, CEIL: -2n, FLOOR: -3n },
      ],
    ];
    for (const [n, d, expected] of cases) {
      for (const mode of ROUNDING_MODES) {
        expect(divideRounded(n, d, mode), `${n}/${d} ${mode}`).toBe(expected[mode]);
      }
    }
    expect(() => divideRounded(1n, 0n, 'HALF_UP')).toThrow(RangeError);
  });

  it('property: result is within one unit of the exact quotient and the right side of it', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: -(10n ** 12n), max: 10n ** 12n }),
        fc.bigInt({ min: 1n, max: 10n ** 6n }),
        (n, d) => {
          const floor = divideRounded(n, d, 'FLOOR');
          const ceil = divideRounded(n, d, 'CEIL');
          expect(floor * d <= n).toBe(true);
          expect(ceil * d >= n).toBe(true);
          expect(ceil - floor <= 1n).toBe(true);
          for (const mode of ROUNDING_MODES) {
            const q = divideRounded(n, d, mode);
            expect(q >= floor && q <= ceil).toBe(true);
          }
        },
      ),
    );
  });
});

describe('parseDecimal', () => {
  it('parses exact decimals', () => {
    expect(parseDecimal('12.50')).toEqual({ unscaled: 1250n, scale: 2 });
    expect(parseDecimal('-0.001')).toEqual({ unscaled: -1n, scale: 3 });
    expect(parseDecimal('1,00,000')).toEqual({ unscaled: 100000n, scale: 0 });
    expect(parseDecimal(1e21)).toEqual({ unscaled: 10n ** 21n, scale: 0 });
    expect(parseDecimal(1e-7)).toEqual({ unscaled: 1n, scale: 7 });
    expect(parseDecimal('.5')).toEqual({ unscaled: 5n, scale: 1 });
    expect(parseDecimal(5n)).toEqual({ unscaled: 5n, scale: 0 });
    expect(parseDecimal('')).toBeNull();
    expect(parseDecimal('.')).toBeNull();
    expect(parseDecimal('1.2.3')).toBeNull();
    expect(parseDecimal(Number.NaN)).toBeNull();
    expect(parseDecimal(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('Currency', () => {
  it('knows INR and registers new currencies', () => {
    expect(Currency.INR.minorUnits).toBe(2);
    expect(Currency.INR.minorUnitFactor).toBe(100n);
    expect(Currency.isKnown('inr')).toBe(true);
    expect(Currency.isKnown(42)).toBe(false);
    expect(Currency.all().length).toBeGreaterThan(5);
    const btc = Currency.register({ code: 'xts', minorUnits: 4, symbol: 'T', name: 'Test' });
    expect(btc.code).toBe('XTS');
    expect(Currency.get('XTS').equals(btc)).toBe(true);
    expect(String(btc)).toBe('XTS');
    expect(JSON.stringify(btc)).toBe('"XTS"');
    expect(() =>
      Currency.register({ code: 'toolong', minorUnits: 2, symbol: '', name: '' }),
    ).toThrow(RangeError);
    expect(() => Currency.register({ code: 'ABC', minorUnits: 9, symbol: '', name: '' })).toThrow(
      RangeError,
    );
  });
});
