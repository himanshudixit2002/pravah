import {
  CommonErrors,
  Money,
  Quantity,
  err,
  ok,
  type DomainError,
  type Result,
  type UnitCode,
} from '@pravah/kernel';
import { type z } from 'zod';

/**
 * Use cases re-validate their input with the contract schema: server actions already did, but
 * mobile RPC paths and other modules call use cases directly, and a cheap parse keeps the domain
 * free from malformed data. Issues are reported as `VALIDATION_FAILED` with field paths.
 */
export function parseInput<S extends z.ZodType>(
  schema: S,
  input: unknown,
): Result<z.output<S>, DomainError> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.ValidationFailed({
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    }),
  );
}

/** Contract money (validated digits and a code) to `Money`; an unknown currency is a validation error. */
export function moneyOf(input: {
  readonly amount: string;
  readonly currency: string;
}): Result<Money, DomainError> {
  try {
    return ok(Money.of(input.amount, input.currency));
  } catch {
    return err(CommonErrors.ValidationFailed({ field: 'currency', currency: input.currency }));
  }
}

/** A validated decimal string ("2.5") in the line's unit. */
export function quantityOf(value: string, unit: UnitCode): Quantity {
  return Quantity.of(value, unit);
}

export function dateOf(value: string | null | undefined, fallback: Date): Date {
  return value === null || value === undefined ? fallback : new Date(value);
}

export function textOrNull(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}
