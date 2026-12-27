import { CommonErrors, err, isUuid, ok, type DomainError, type Result } from '@pravah/kernel';

export function invalid(field: string, reason: string): DomainError {
  return CommonErrors.ValidationFailed({ field, reason });
}

/**
 * Optional free text: `null`, `undefined` and blank become `null`; otherwise trimmed and capped.
 * Control characters other than line breaks and tabs are refused (they render badly and hide text).
 */
export function optionalText(
  field: string,
  value: string | null | undefined,
  max: number,
): Result<string | null, DomainError> {
  if (value === null || value === undefined) return ok(null);
  const trimmed = value.trim();
  if (trimmed.length === 0) return ok(null);
  // Code points, not UTF-16 units: Postgres `length()` counts characters, so both sides agree on emoji.
  if (codePointLength(trimmed) > max) return err(invalid(field, `at most ${max} characters`));
  if (hasForbiddenControl(trimmed)) return err(invalid(field, 'contains control characters'));
  return ok(trimmed);
}

/** Required free text, trimmed, between 1 and `max` characters. */
export function requiredText(
  field: string,
  value: string,
  max: number,
): Result<string, DomainError> {
  const text = optionalText(field, value, max);
  if (!text.ok) return text;
  if (text.value === null) return err(invalid(field, 'is required'));
  return ok(text.value);
}

/** Up to `max` distinct UUIDs, lower-cased, order kept (the first photo is the cover). */
export function uuidList(
  field: string,
  values: readonly string[],
  max: number,
): Result<readonly string[], DomainError> {
  if (values.length > max) return err(invalid(field, `at most ${max}`));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (!isUuid(value)) return err(invalid(field, 'every entry must be a UUID'));
    const normalized = value.toLowerCase();
    if (seen.has(normalized)) return err(invalid(field, 'entries must be distinct'));
    seen.add(normalized);
    out.push(normalized);
  }
  return ok(out);
}

export function codePointLength(text: string): number {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

function hasForbiddenControl(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    const isControl = code < 0x20 || (code >= 0x7f && code < 0xa0);
    if (isControl && ch !== '\n' && ch !== '\r' && ch !== '\t') return true;
  }
  return false;
}
