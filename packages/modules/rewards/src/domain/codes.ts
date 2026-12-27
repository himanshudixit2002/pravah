import { err, ok, type DomainError, type RandomnessSource, type Result } from '@pravah/kernel';
import { RewardsErrors } from './errors';

/** 32 symbols: no 0/O or 1/I, so codes read aloud or typed from a receipt cannot be confused. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const DEFAULT_CODE_LENGTH = 10;
export const MIN_CODE_LENGTH = 8;
export const MAX_CODE_LENGTH = 24;
export const CODE_PREFIX_PATTERN = /^[A-Z0-9]{1,12}$/;

/** Prefix (optional, business-chosen) and the length of the random part. */
export interface CodeSpec {
  readonly prefix: string | null;
  readonly length: number;
}

export function validateCodeSpec(spec: CodeSpec): Result<CodeSpec, DomainError> {
  const issues: string[] = [];
  if (spec.prefix !== null && !CODE_PREFIX_PATTERN.test(spec.prefix)) {
    issues.push('prefix must be 1-12 upper-case letters or digits');
  }
  if (!Number.isInteger(spec.length) || spec.length < MIN_CODE_LENGTH || spec.length > MAX_CODE_LENGTH) {
    issues.push(`length must be ${MIN_CODE_LENGTH}-${MAX_CODE_LENGTH}`);
  }
  return issues.length > 0 ? err(RewardsErrors.CodeSpecInvalid({ issues })) : ok(spec);
}

/** Port: mints codes. Uniqueness is guaranteed by the database (unique (organization_id, code)). */
export interface CodeGenerator {
  generate(spec: CodeSpec): string;
}

/** `PREFIX-XXXXXXXXXX`, or the random part alone. */
export function formatCode(prefix: string | null, body: string): string {
  return prefix === null ? body : `${prefix}-${body}`;
}

/**
 * Cryptographically random codes through the kernel `RandomnessSource` (Web Crypto in production): each
 * symbol is an unbiased draw from the 32-symbol alphabet (5 bits), so the default 10 symbols carry 50
 * bits, far beyond what rate-limited guessing can reach.
 */
export class SecureCodeGenerator implements CodeGenerator {
  constructor(private readonly random: RandomnessSource) {}

  generate(spec: CodeSpec): string {
    const checked = validateCodeSpec(spec);
    if (!checked.ok) throw new RangeError(checked.error.toString());
    const body = Array.from({ length: spec.length }, () =>
      CODE_ALPHABET.charAt(this.random.int(CODE_ALPHABET.length)),
    ).join('');
    return formatCode(spec.prefix, body);
  }
}

/** What a person typed or a scanner read, in the stored form: trimmed, upper-case, no spaces. */
export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

/** True when `code` has the shape `SecureCodeGenerator` produces for `spec`. */
export function matchesSpec(code: string, spec: CodeSpec): boolean {
  const prefix = spec.prefix === null ? '' : `${spec.prefix}-`;
  if (!code.startsWith(prefix)) return false;
  const body = code.slice(prefix.length);
  return body.length === spec.length && [...body].every((ch) => CODE_ALPHABET.includes(ch));
}
