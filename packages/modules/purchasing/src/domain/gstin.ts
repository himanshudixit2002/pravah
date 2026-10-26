/**
 * GST state codes a registration can carry (25 and 28 were merged away; 97 is "other territory").
 * The same list as the tax module's `INDIAN_STATE_CODES`, kept here because domain code imports
 * nothing but the kernel; the application layer re-validates GSTINs through `@pravah/tax`.
 */
export const GST_STATE_CODES: readonly string[] = [
  '01',
  '02',
  '03',
  '04',
  '05',
  '06',
  '07',
  '08',
  '09',
  '10',
  '11',
  '12',
  '13',
  '14',
  '15',
  '16',
  '17',
  '18',
  '19',
  '20',
  '21',
  '22',
  '23',
  '24',
  '26',
  '27',
  '29',
  '30',
  '31',
  '32',
  '33',
  '34',
  '35',
  '36',
  '37',
  '38',
  '97',
];

const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function isGstStateCode(value: unknown): value is string {
  return typeof value === 'string' && GST_STATE_CODES.includes(value);
}

/** Mod-36 check character of the first fourteen characters (GSTN's Luhn variant). */
export function gstinCheckCharacter(first14: string): string {
  let sum = 0;
  for (let i = 0; i < first14.length; i += 1) {
    const product = ALPHABET.indexOf(first14.charAt(i)) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return ALPHABET.charAt((36 - (sum % 36)) % 36);
}

/** Upper-cased, trimmed GSTIN, or null when the format, state code or check character is wrong. */
export function normalizeGstin(raw: string): string | null {
  const value = raw.trim().toUpperCase();
  if (!GSTIN_PATTERN.test(value)) return null;
  if (!isGstStateCode(value.slice(0, 2))) return null;
  return gstinCheckCharacter(value.slice(0, 14)) === value.charAt(14) ? value : null;
}

export function normalizePan(raw: string): string | null {
  const value = raw.trim().toUpperCase();
  return PAN_PATTERN.test(value) ? value : null;
}

/** Builds a valid GSTIN from a state code and PAN (fixtures and tests). */
export function buildGstin(stateCode: string, pan: string, entity = '1'): string {
  const first14 = `${stateCode}${pan.toUpperCase()}${entity}Z`;
  return `${first14}${gstinCheckCharacter(first14)}`;
}
