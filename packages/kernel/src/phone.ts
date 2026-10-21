import { CommonErrors, type DomainError } from './domain-error';
import { err, ok, type Result } from './result';

/** ISO 3166-1 alpha-2 country code; 'IN' has precise rules, others use generic E.164 validation. */
export type CountryCode = string;

interface CountryRule {
  readonly dialCode: string;
  readonly nationalPattern: RegExp;
  readonly nationalFormat: (digits: string) => string;
}

/** India first. Other countries fall back to generic E.164 validation; add precise rules here when needed. */
const COUNTRY_RULES: Readonly<Record<string, CountryRule>> = {
  IN: {
    dialCode: '91',
    nationalPattern: /^[6-9]\d{9}$/,
    nationalFormat: (d) => `${d.slice(0, 5)} ${d.slice(5)}`,
  },
};

const E164_PATTERN = /^\+[1-9]\d{6,14}$/;

/** An E.164 phone number, e.g. +919876543210. */
export class Phone {
  private constructor(
    readonly e164: string,
    readonly countryCode: CountryCode,
  ) {}

  static create(raw: string, defaultCountry: CountryCode = 'IN'): Result<Phone, DomainError> {
    const invalid = () =>
      err(CommonErrors.ValidationFailed({ field: 'phone', reason: 'invalid phone number' }));
    let cleaned = raw.trim().replace(/[\s\-().]/g, '');
    if (cleaned.startsWith('00')) cleaned = `+${cleaned.slice(2)}`;
    const rule = COUNTRY_RULES[defaultCountry];

    if (!cleaned.startsWith('+')) {
      if (!rule) return invalid();
      let national = cleaned.replace(/^0+/, '');
      if (national.startsWith(rule.dialCode) && national.length === rule.dialCode.length + 10) {
        national = national.slice(rule.dialCode.length);
      }
      if (!rule.nationalPattern.test(national)) return invalid();
      return ok(new Phone(`+${rule.dialCode}${national}`, defaultCountry));
    }

    if (!E164_PATTERN.test(cleaned)) return invalid();
    for (const [country, r] of Object.entries(COUNTRY_RULES)) {
      if (cleaned.startsWith(`+${r.dialCode}`)) {
        const national = cleaned.slice(r.dialCode.length + 1);
        if (!r.nationalPattern.test(national)) return invalid();
        return ok(new Phone(cleaned, country));
      }
    }
    return ok(new Phone(cleaned, 'XX'));
  }

  static isValid(raw: string, defaultCountry: CountryCode = 'IN'): boolean {
    return Phone.create(raw, defaultCountry).ok;
  }

  /** Throws on invalid input; for constants and tests. */
  static unsafe(raw: string, defaultCountry: CountryCode = 'IN'): Phone {
    const r = Phone.create(raw, defaultCountry);
    if (!r.ok) throw new RangeError(r.error.message);
    return r.value;
  }

  get dialCode(): string {
    const rule = COUNTRY_RULES[this.countryCode];
    return rule ? rule.dialCode : '';
  }

  /** Digits after the dial code. */
  get nationalNumber(): string {
    return this.e164.slice(1 + this.dialCode.length);
  }

  /** "98765 43210" for India, E.164 otherwise. */
  formatNational(): string {
    const rule = COUNTRY_RULES[this.countryCode];
    return rule ? rule.nationalFormat(this.nationalNumber) : this.e164;
  }

  /** "+91 98XXX XX210": enough to recognise your own number, not enough to dial it. */
  masked(): string {
    const national = this.nationalNumber;
    if (national.length < 6) return `${this.e164.slice(0, 3)}XXXX`;
    const head = national.slice(0, 2);
    const tail = national.slice(-3);
    const middle = 'X'.repeat(national.length - 5);
    const masked = `${head}${middle}${tail}`;
    const rule = COUNTRY_RULES[this.countryCode];
    return rule ? `+${this.dialCode} ${rule.nationalFormat(masked)}` : `+${masked}`;
  }

  equals(other: Phone): boolean {
    return this.e164 === other.e164;
  }

  toJSON(): string {
    return this.e164;
  }

  toString(): string {
    return this.e164;
  }
}
