import { Money, type Result, err, ok, type DomainError, type Currency } from '@pravah/kernel';
import { TaxErrors } from './errors';
import { englishIndianWords, parseEnglishIndianWords } from './number-words-english';
import { hindiIndianWords } from './number-words-hindi';
import { type TaxLocale } from './tax-types';

interface CurrencyWords {
  readonly major: string;
  readonly minor: string;
}

/** Unit names per currency and locale; unknown currencies fall back to their ISO name. */
const ENGLISH_CURRENCY_WORDS: Readonly<Record<string, CurrencyWords>> = {
  INR: { major: 'Rupees', minor: 'Paise' },
  USD: { major: 'Dollars', minor: 'Cents' },
  EUR: { major: 'Euros', minor: 'Cents' },
  GBP: { major: 'Pounds', minor: 'Pence' },
  AED: { major: 'Dirhams', minor: 'Fils' },
  SGD: { major: 'Dollars', minor: 'Cents' },
  JPY: { major: 'Yen', minor: '' },
  KWD: { major: 'Dinars', minor: 'Fils' },
};

const HINDI_CURRENCY_WORDS: Readonly<Record<string, CurrencyWords>> = {
  INR: { major: 'रुपये', minor: 'पैसे' },
};

/** Amounts at or above this many major units are refused rather than printed as a wall of crores. */
export const MAX_WORDS_MAJOR_UNITS = 10n ** 16n;

function englishWordsFor(currency: Currency): CurrencyWords {
  return ENGLISH_CURRENCY_WORDS[currency.code] ?? { major: currency.name, minor: 'Minor Units' };
}

function split(money: Money): { negative: boolean; major: bigint; minor: bigint } {
  const factor = money.currency.minorUnitFactor;
  const magnitude = money.amount < 0n ? -money.amount : money.amount;
  return { negative: money.amount < 0n, major: magnitude / factor, minor: magnitude % factor };
}

/**
 * English, Indian system: "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Paise
 * Seventy Eight Only". Whole amounts drop the paise clause; negatives are prefixed with "Minus".
 */
export function amountInWordsEnglish(money: Money): Result<string, DomainError> {
  const { negative, major, minor } = split(money);
  if (major >= MAX_WORDS_MAJOR_UNITS)
    return err(TaxErrors.AmountTooLarge({ amount: money.toJSON() }));
  const words = englishWordsFor(money.currency);
  const parts = [`${words.major} ${englishIndianWords(major)}`];
  if (minor > 0n && words.minor !== '')
    parts.push(`and ${words.minor} ${englishIndianWords(minor)}`);
  const sentence = `${parts.join(' ')} Only`;
  return ok(negative ? `Minus ${sentence}` : sentence);
}

/** Hindi: "एक लाख तेईस हज़ार चार सौ छप्पन रुपये और अठहत्तर पैसे मात्र". */
export function amountInWordsHindi(money: Money): Result<string, DomainError> {
  const { negative, major, minor } = split(money);
  if (major >= MAX_WORDS_MAJOR_UNITS)
    return err(TaxErrors.AmountTooLarge({ amount: money.toJSON() }));
  const words = HINDI_CURRENCY_WORDS[money.currency.code];
  if (!words) {
    // Hindi unit names exist only for rupees; other currencies read their ISO code.
    const parts = [`${hindiIndianWords(major)} ${money.currency.code}`];
    if (minor > 0n) parts.push(`और ${hindiIndianWords(minor)} ${money.currency.code} (minor)`);
    const sentence = `${parts.join(' ')} मात्र`;
    return ok(negative ? `ऋण ${sentence}` : sentence);
  }
  const parts = [`${hindiIndianWords(major)} ${words.major}`];
  if (minor > 0n) parts.push(`और ${hindiIndianWords(minor)} ${words.minor}`);
  const sentence = `${parts.join(' ')} मात्र`;
  return ok(negative ? `ऋण ${sentence}` : sentence);
}

/** Amount in words for an invoice, in the requested language. */
export function amountInWords(money: Money, locale: TaxLocale = 'en'): Result<string, DomainError> {
  return locale === 'hi' ? amountInWordsHindi(money) : amountInWordsEnglish(money);
}

/**
 * Inverse of `amountInWordsEnglish` for INR: "Rupees ... and Paise ... Only" back to Money, or null
 * when the sentence does not follow the format. Backs the round-trip property test.
 */
export function parseAmountInWordsEnglish(sentence: string): Money | null {
  const match = /^(Minus )?Rupees (.+?)(?: and Paise (.+?))? Only$/.exec(sentence.trim());
  if (!match) return null;
  const major = parseEnglishIndianWords(match[2] ?? '');
  const minor = match[3] === undefined ? 0n : parseEnglishIndianWords(match[3]);
  if (major === null || minor === null || minor >= 100n) return null;
  const amount = major * 100n + minor;
  return Money.of(match[1] ? -amount : amount, 'INR');
}
