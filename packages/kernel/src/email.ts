import { CommonErrors, type DomainError } from './domain-error';
import { err, ok, type Result } from './result';

const EMAIL_PATTERN =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const MAX_LENGTH = 254;

/** A normalised (trimmed, lower-cased) email address. */
export class Email {
  private constructor(readonly value: string) {}

  static create(raw: string): Result<Email, DomainError> {
    const value = raw.trim().toLowerCase();
    if (value.length === 0 || value.length > MAX_LENGTH || !EMAIL_PATTERN.test(value)) {
      return err(
        CommonErrors.ValidationFailed({ field: 'email', reason: 'invalid email address' }),
      );
    }
    return ok(new Email(value));
  }

  static isValid(raw: string): boolean {
    return Email.create(raw).ok;
  }

  /** Throws on invalid input; for constants and tests. */
  static unsafe(raw: string): Email {
    const r = Email.create(raw);
    if (!r.ok) throw new RangeError(r.error.message);
    return r.value;
  }

  get localPart(): string {
    return this.value.slice(0, this.value.indexOf('@'));
  }

  get domain(): string {
    return this.value.slice(this.value.indexOf('@') + 1);
  }

  /** "ra•••@gmail.com" for public display. */
  masked(): string {
    const local = this.localPart;
    const visible = local.slice(0, Math.min(2, local.length));
    return `${visible}•••@${this.domain}`;
  }

  equals(other: Email): boolean {
    return this.value === other.value;
  }

  toJSON(): string {
    return this.value;
  }

  toString(): string {
    return this.value;
  }
}
