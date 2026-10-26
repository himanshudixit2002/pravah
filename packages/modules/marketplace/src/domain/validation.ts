import { CommonErrors, err, isUuid, ok, type DomainError, type Result } from '@pravah/kernel';

/** Format rules shared by the domain (invariants) and the contracts (boundary validation). */
export const ISO_DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
export const PHONE_PATTERN = /^\+?[0-9]{8,15}$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PINCODE_PATTERN = /^[1-9][0-9]{5}$/;
export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
/** Platform category keys and organization category keys: lower snake case. */
export const CATEGORY_KEY_PATTERN = /^[a-z][a-z0-9_]{0,59}$/;

export function invalid(field: string, reason: string): DomainError {
  return CommonErrors.ValidationFailed({ field, reason });
}

/** Trims and collapses whitespace; `null` and blank strings become `null`. */
export function cleanOptional(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed.length === 0 ? null : trimmed;
}

export function optionalText(
  field: string,
  value: string | null | undefined,
  max: number,
): Result<string | null, DomainError> {
  if (value === null || value === undefined) return ok(null);
  const trimmed = value.trim();
  if (trimmed.length === 0) return ok(null);
  return trimmed.length > max ? err(invalid(field, `at most ${max} characters`)) : ok(trimmed);
}

export function requiredText(
  field: string,
  value: string,
  max: number,
): Result<string, DomainError> {
  const trimmed = value.trim();
  if (trimmed.length === 0) return err(invalid(field, 'is required'));
  return trimmed.length > max ? err(invalid(field, `at most ${max} characters`)) : ok(trimmed);
}

/** Absolute `https://` URL (storefront links end up in JSON-LD and on public pages). */
export function optionalHttpsUrl(
  field: string,
  value: string | null | undefined,
  max: number,
): Result<string | null, DomainError> {
  const cleaned = cleanOptional(value);
  if (cleaned === null) return ok(null);
  if (cleaned.length > max) return err(invalid(field, `at most ${max} characters`));
  return isHttpsUrl(cleaned) ? ok(cleaned) : err(invalid(field, 'must be an https:// URL'));
}

export function isHttpsUrl(value: string): boolean {
  return /^https:\/\/[^\s/$.?#][^\s]*$/i.test(value);
}

/** Phone numbers keep digits and a leading `+`; spaces, dots and hyphens are dropped. */
export function optionalPhone(
  field: string,
  value: string | null | undefined,
): Result<string | null, DomainError> {
  const cleaned = cleanOptional(value);
  if (cleaned === null) return ok(null);
  const compact = cleaned.replace(/[\s().-]/g, '');
  return PHONE_PATTERN.test(compact)
    ? ok(compact)
    : err(invalid(field, 'must be 8 to 15 digits with an optional +'));
}

export function optionalEmail(
  field: string,
  value: string | null | undefined,
): Result<string | null, DomainError> {
  const cleaned = cleanOptional(value);
  if (cleaned === null) return ok(null);
  const lower = cleaned.toLowerCase();
  return lower.length <= 254 && EMAIL_PATTERN.test(lower)
    ? ok(lower)
    : err(invalid(field, 'is not a valid email address'));
}

/** Unique UUIDs, at most `max` of them, order kept. */
export function uniqueIds<T extends string>(
  field: string,
  ids: readonly string[],
  max: number,
): Result<T[], DomainError> {
  const out: T[] = [];
  for (const id of ids) {
    if (!isUuid(id)) return err(invalid(field, 'must contain ids'));
    if (!out.includes(id as T)) out.push(id as T);
  }
  return out.length > max ? err(invalid(field, `at most ${max} items`)) : ok(out);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
