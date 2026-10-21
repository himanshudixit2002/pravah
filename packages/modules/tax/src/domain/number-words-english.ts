/**
 * Integers to English words in the Indian system (hundred, thousand, lakh, crore). Pure and exact on
 * bigint, so "amount in words" on an invoice never goes through floating point.
 */
export const ENGLISH_UNITS = [
  'Zero',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
] as const;

export const ENGLISH_TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
] as const;

export const ENGLISH_SCALES = {
  hundred: 'Hundred',
  thousand: 'Thousand',
  lakh: 'Lakh',
  crore: 'Crore',
} as const;

const LAKH = 100_000n;
const CRORE = 10_000_000n;

function belowHundred(n: number): string {
  if (n < 20) return ENGLISH_UNITS[n] ?? '';
  const tens = ENGLISH_TENS[Math.floor(n / 10)] ?? '';
  const unit = n % 10;
  return unit === 0 ? tens : `${tens} ${ENGLISH_UNITS[unit] ?? ''}`;
}

function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundreds > 0) parts.push(`${ENGLISH_UNITS[hundreds] ?? ''} ${ENGLISH_SCALES.hundred}`);
  if (rest > 0) parts.push(belowHundred(rest));
  return parts.join(' ');
}

/** Words for a non-negative integer: 12345678 -> "One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight". */
export function englishIndianWords(value: bigint): string {
  if (value < 0n) throw new RangeError('englishIndianWords expects a non-negative integer');
  if (value === 0n) return ENGLISH_UNITS[0];
  const parts: string[] = [];
  const crores = value / CRORE;
  let rest = value % CRORE;
  if (crores > 0n) parts.push(`${englishIndianWords(crores)} ${ENGLISH_SCALES.crore}`);
  const lakhs = Number(rest / LAKH);
  rest %= LAKH;
  if (lakhs > 0) parts.push(`${belowHundred(lakhs)} ${ENGLISH_SCALES.lakh}`);
  const thousands = Number(rest / 1000n);
  rest %= 1000n;
  if (thousands > 0) parts.push(`${belowHundred(thousands)} ${ENGLISH_SCALES.thousand}`);
  const units = Number(rest);
  if (units > 0) parts.push(belowThousand(units));
  return parts.join(' ');
}

const WORD_VALUES: ReadonlyMap<string, bigint> = new Map<string, bigint>([
  ...ENGLISH_UNITS.map((w, i) => [w.toLowerCase(), BigInt(i)] as const),
  ...ENGLISH_TENS.filter((w) => w !== '').map(
    (w, i) => [w.toLowerCase(), BigInt((i + 2) * 10)] as const,
  ),
]);

/**
 * Inverse of `englishIndianWords`: parses words back to an integer, or returns null when a token is
 * unknown. Used by the property test that round-trips every amount in a range.
 */
export function parseEnglishIndianWords(text: string): bigint | null {
  const tokens = text
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .map((t) => t.toLowerCase());
  if (tokens.length === 0) return null;
  const lastCrore = tokens.lastIndexOf(ENGLISH_SCALES.crore.toLowerCase());
  if (lastCrore >= 0) {
    const left = parseEnglishIndianWords(tokens.slice(0, lastCrore).join(' '));
    const rightTokens = tokens.slice(lastCrore + 1);
    const right = rightTokens.length === 0 ? 0n : parseEnglishIndianWords(rightTokens.join(' '));
    if (left === null || right === null) return null;
    return left * CRORE + right;
  }
  let total = 0n;
  let current = 0n;
  for (const token of tokens) {
    if (token === ENGLISH_SCALES.hundred.toLowerCase()) {
      if (current === 0n) return null;
      current *= 100n;
    } else if (token === ENGLISH_SCALES.thousand.toLowerCase()) {
      total += current * 1000n;
      current = 0n;
    } else if (token === ENGLISH_SCALES.lakh.toLowerCase()) {
      total += current * LAKH;
      current = 0n;
    } else {
      const value = WORD_VALUES.get(token);
      if (value === undefined) return null;
      current += value;
    }
  }
  return total + current;
}
