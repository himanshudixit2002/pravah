import { CommonErrors, err, ok, type DomainError, type Result } from '@pravah/kernel';

/** Shared field checks; failures are `VALIDATION_FAILED` with the field name and reason. */
export function invalid(field: string, reason: string): Result<never, DomainError> {
  return err(CommonErrors.ValidationFailed({ field, reason }));
}

export function requiredText(
  field: string,
  value: string,
  max: number,
): Result<string, DomainError> {
  const trimmed = value.trim();
  if (trimmed.length === 0) return invalid(field, 'required');
  if (trimmed.length > max) return invalid(field, `at most ${max} characters`);
  return ok(trimmed);
}

export function optionalText(
  field: string,
  value: string | null | undefined,
  max: number,
): Result<string | null, DomainError> {
  if (value === null || value === undefined) return ok(null);
  const trimmed = value.trim();
  if (trimmed.length === 0) return ok(null);
  if (trimmed.length > max) return invalid(field, `at most ${max} characters`);
  return ok(trimmed);
}

export function integerIn(
  field: string,
  value: number,
  min: number,
  max: number,
): Result<number, DomainError> {
  if (!Number.isInteger(value) || value < min || value > max) {
    return invalid(field, `must be an integer between ${min} and ${max}`);
  }
  return ok(value);
}

/** Calendar days added in UTC (prize claim windows, plays). */
export function addDays(at: Date, days: number): Date {
  return new Date(at.getTime() + days * 86_400_000);
}

/**
 * Calendar months added in UTC with the day clamped to the target month (points expiry):
 * 31 January + 1 month is 28 or 29 February.
 */
export function addMonths(at: Date, months: number): Date {
  const year = at.getUTCFullYear();
  const month = at.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(
      year,
      month,
      Math.min(at.getUTCDate(), lastDay),
      at.getUTCHours(),
      at.getUTCMinutes(),
      at.getUTCSeconds(),
      at.getUTCMilliseconds(),
    ),
  );
}
