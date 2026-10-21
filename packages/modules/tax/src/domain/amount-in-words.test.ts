import { Money } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  MAX_WORDS_MAJOR_UNITS,
  amountInWords,
  amountInWordsEnglish,
  amountInWordsHindi,
  parseAmountInWordsEnglish,
} from './amount-in-words';
import { TaxErrors } from './errors';
import { englishIndianWords, parseEnglishIndianWords } from './number-words-english';
import { hindiIndianWords } from './number-words-hindi';

const inr = (major: string) => Money.fromMajor(major, 'INR');

describe('amountInWords (English)', () => {
  it.each([
    ['0', 'Rupees Zero Only'],
    ['1', 'Rupees One Only'],
    ['0.01', 'Rupees Zero and Paise One Only'],
    ['19.99', 'Rupees Nineteen and Paise Ninety Nine Only'],
    ['100', 'Rupees One Hundred Only'],
    ['101', 'Rupees One Hundred One Only'],
    ['1000', 'Rupees One Thousand Only'],
    ['99999', 'Rupees Ninety Nine Thousand Nine Hundred Ninety Nine Only'],
    ['100000', 'Rupees One Lakh Only'],
    [
      '123456.78',
      'Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Paise Seventy Eight Only',
    ],
    ['10000000', 'Rupees One Crore Only'],
    [
      '12345678',
      'Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Only',
    ],
    ['1000000000000', 'Rupees One Lakh Crore Only'],
    ['-45.50', 'Minus Rupees Forty Five and Paise Fifty Only'],
  ])('%s -> %s', (major, words) => {
    expect(amountInWordsEnglish(inr(major))).toEqual({ ok: true, value: words });
    expect(amountInWords(inr(major))).toEqual({ ok: true, value: words });
  });

  it('names other currencies and skips minor units that do not exist', () => {
    expect(amountInWordsEnglish(Money.fromMajor('12.34', 'USD'))).toEqual({
      ok: true,
      value: 'Dollars Twelve and Cents Thirty Four Only',
    });
    expect(amountInWordsEnglish(Money.fromMajor('500', 'JPY'))).toEqual({
      ok: true,
      value: 'Yen Five Hundred Only',
    });
    expect(amountInWordsEnglish(Money.fromMajor('1.5', 'KWD'))).toEqual({
      ok: true,
      value: 'Dinars One and Fils Five Hundred Only',
    });
  });

  it('refuses amounts beyond ten thousand lakh crore', () => {
    const huge = Money.of(MAX_WORDS_MAJOR_UNITS * 100n, 'INR');
    const result = amountInWordsEnglish(huge);
    expect(!result.ok && result.error.code).toBe(TaxErrors.AmountTooLarge.code);
    expect(amountInWordsHindi(huge).ok).toBe(false);
  });

  it('round-trips every amount through the inverse table (property)', () => {
    fc.assert(
      fc.property(fc.bigInt({ min: -(10n ** 14n), max: 10n ** 14n }), (paise) => {
        const money = Money.of(paise, 'INR');
        const words = amountInWordsEnglish(money);
        expect(words.ok).toBe(true);
        if (!words.ok) return;
        expect(parseAmountInWordsEnglish(words.value)?.equals(money)).toBe(true);
      }),
      { numRuns: 500 },
    );
  });

  it('parses nothing that is not in the format', () => {
    expect(parseAmountInWordsEnglish('Rupees Blue Only')).toBeNull();
    expect(parseAmountInWordsEnglish('hello')).toBeNull();
    expect(parseAmountInWordsEnglish('Rupees One and Paise One Hundred Only')).toBeNull();
    expect(parseEnglishIndianWords('')).toBeNull();
    expect(parseEnglishIndianWords('Hundred')).toBeNull();
    expect(parseEnglishIndianWords('One Crore')).toBe(10_000_000n);
    expect(parseEnglishIndianWords('Two Crore Five')).toBe(20_000_005n);
    expect(() => englishIndianWords(-1n)).toThrow(RangeError);
  });
});

describe('amountInWords (Hindi)', () => {
  it.each([
    ['0', 'शून्य रुपये मात्र'],
    ['1', 'एक रुपये मात्र'],
    ['21', 'इक्कीस रुपये मात्र'],
    ['99', 'निन्यानवे रुपये मात्र'],
    ['100', 'एक सौ रुपये मात्र'],
    ['123456.78', 'एक लाख तेईस हज़ार चार सौ छप्पन रुपये और अठहत्तर पैसे मात्र'],
    ['12345678', 'एक करोड़ तेईस लाख पैंतालीस हज़ार छह सौ अठहत्तर रुपये मात्र'],
    ['-5.05', 'ऋण पाँच रुपये और पाँच पैसे मात्र'],
  ])('%s -> %s', (major, words) => {
    expect(amountInWords(inr(major), 'hi')).toEqual({ ok: true, value: words });
  });

  it('falls back to the ISO code for currencies without Hindi unit names', () => {
    expect(amountInWordsHindi(Money.fromMajor('2.50', 'USD'))).toEqual({
      ok: true,
      value: 'दो USD और पचास USD (minor) मात्र',
    });
    expect(amountInWordsHindi(Money.fromMajor('-3', 'USD'))).toEqual({
      ok: true,
      value: 'ऋण तीन USD मात्र',
    });
    expect(() => hindiIndianWords(-1n)).toThrow(RangeError);
  });

  it('composes every number below one hundred thousand without blanks (property)', () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: 10n ** 9n }), (n) => {
        const words = hindiIndianWords(n);
        expect(words.length).toBeGreaterThan(0);
        expect(words).not.toMatch(/\s{2}|^\s|\s$/);
      }),
      { numRuns: 300 },
    );
  });
});
