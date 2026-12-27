import {
  CommonErrors,
  Money,
  Quantity,
  err,
  ok,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { type z } from 'zod';

/**
 * Use cases re-validate their input with the contract schema: server actions already did, but
 * mobile RPC paths and other modules call use cases directly. Issues become `VALIDATION_FAILED`.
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

/** "1.5" → 1500n (the contract already checked the shape). */
export function scaledOf(quantity: string): bigint {
  return Quantity.of(quantity).scaled;
}

export function moneyOf(amount: { readonly amount: string; readonly currency: string }): Money {
  return Money.of(BigInt(amount.amount), amount.currency);
}
