import { CommonErrors, Money, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { type z } from 'zod';
import { type MoneyJson } from '../contracts/common';

/**
 * Use cases re-validate their input with the contract schema: server actions already did, but mobile
 * RPC paths and handlers call use cases directly, and a cheap parse keeps malformed data out of the
 * domain. Issues are reported as `VALIDATION_FAILED` with field paths.
 */
export function parseInput<S extends z.ZodType>(
  schema: S,
  input: unknown,
): Result<z.output<S>, DomainError> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.ValidationFailed({
      issues: parsed.error.issues.map((i) => ({
        path: i.path.join('.') || '$',
        message: i.message,
      })),
    }),
  );
}

/** Money from a contract value; an unknown currency is a validation failure, not a crash. */
export function moneyOf(json: MoneyJson, field: string): Result<Money, DomainError> {
  try {
    return ok(Money.of(json.amount, json.currency));
  } catch {
    return err(CommonErrors.ValidationFailed({ field, reason: 'unknown currency' }));
  }
}

/** Bounded retry for writes that can lose a race and are safe to recompute. */
export async function withRetries<T>(
  attempts: number,
  retryable: (error: DomainError) => boolean,
  run: () => Promise<Result<T, DomainError>>,
): Promise<Result<T, DomainError>> {
  let last = await run();
  for (let i = 1; i < attempts && !last.ok && retryable(last.error); i++) last = await run();
  return last;
}
