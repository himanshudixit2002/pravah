import { CommonErrors, err, ok, type DomainError, type Result } from '@pravah/kernel';

/** Format rules shared by the domain (invariants) and the contracts (boundary validation). */
export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
export const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
export const STATE_CODE_PATTERN = /^[0-9]{2}$/;
export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
export const BRANCH_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{0,19}$/;
export const ROLE_KEY_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;
export const PERMISSION_KEY_PATTERN = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;
export const TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
export const ISO_DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
export const SERIES_PREFIX_PATTERN = /^[A-Z0-9][A-Z0-9/-]{0,9}$/;
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 120;
export const STORY_MAX = 2000;
export const MAX_CATEGORY_KEYS = 10;
export const SERIES_PADDING_MIN = 1;
export const SERIES_PADDING_MAX = 8;
export const MAX_VERIFICATION_DOCUMENTS = 10;

export function invalid(field: string, reason: string): DomainError {
  return CommonErrors.ValidationFailed({ field, reason });
}

export function requireLength(
  field: string,
  value: string,
  min: number,
  max: number,
): Result<string, DomainError> {
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    return err(invalid(field, `must be between ${min} and ${max} characters`));
  }
  return ok(trimmed);
}

export function requirePattern(
  field: string,
  value: string,
  pattern: RegExp,
  reason: string,
): Result<string, DomainError> {
  return pattern.test(value) ? ok(value) : err(invalid(field, reason));
}

/** Accepts `null`/empty as "not set"; otherwise the value must match the pattern. */
export function optionalPattern(
  field: string,
  value: string | null | undefined,
  pattern: RegExp,
  reason: string,
): Result<string | null, DomainError> {
  if (value === null || value === undefined || value.trim() === '') return ok(null);
  const normalized = value.trim().toUpperCase();
  return pattern.test(normalized) ? ok(normalized) : err(invalid(field, reason));
}

export function requireIntegerInRange(
  field: string,
  value: number,
  min: number,
  max: number,
): Result<number, DomainError> {
  if (!Number.isInteger(value) || value < min || value > max) {
    return err(invalid(field, `must be an integer between ${min} and ${max}`));
  }
  return ok(value);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
