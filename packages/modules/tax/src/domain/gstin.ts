import { CommonErrors, type DomainError, err, ok, type Result } from '@pravah/kernel';
import { isIndianStateCode } from './state-codes';

const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * The GSTIN check digit: a mod-36 Luhn variant. Each of the first fourteen characters is weighted 1, 2,
 * 1, 2, ..., the product is reduced by summing its base-36 digits, and the check character makes the
 * total a multiple of 36.
 */
export function gstinCheckDigit(first14: string): string {
  let sum = 0;
  for (let i = 0; i < first14.length; i += 1) {
    const value = ALPHABET.indexOf(first14.charAt(i));
    const product = value * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return ALPHABET.charAt((36 - (sum % 36)) % 36);
}

/** A validated Goods and Services Tax Identification Number: 15 characters with a check digit. */
export class Gstin {
  private constructor(readonly value: string) {}

  static create(raw: string): Result<Gstin, DomainError> {
    const value = raw.trim().toUpperCase();
    const invalid = (reason: string) =>
      err(CommonErrors.ValidationFailed({ field: 'gstin', reason }));
    if (!GSTIN_PATTERN.test(value)) return invalid('invalid GSTIN format');
    if (!isIndianStateCode(value.slice(0, 2))) return invalid('unknown state code');
    if (gstinCheckDigit(value.slice(0, 14)) !== value.charAt(14))
      return invalid('check digit mismatch');
    return ok(new Gstin(value));
  }

  static isValid(raw: string): boolean {
    return Gstin.create(raw).ok;
  }

  /** Throws on invalid input; for constants and tests. */
  static unsafe(raw: string): Gstin {
    const r = Gstin.create(raw);
    if (!r.ok) throw new RangeError(r.error.message);
    return r.value;
  }

  /** Builds a valid GSTIN from a state code and PAN (tests and fixtures), computing the check digit. */
  static build(stateCode: string, pan: string, entityNumber = '1'): Gstin {
    const first14 = `${stateCode}${pan.toUpperCase()}${entityNumber}Z`;
    return Gstin.unsafe(`${first14}${gstinCheckDigit(first14)}`);
  }

  get stateCode(): string {
    return this.value.slice(0, 2);
  }

  get pan(): string {
    return this.value.slice(2, 12);
  }

  equals(other: Gstin): boolean {
    return this.value === other.value;
  }

  toJSON(): string {
    return this.value;
  }

  toString(): string {
    return this.value;
  }
}
