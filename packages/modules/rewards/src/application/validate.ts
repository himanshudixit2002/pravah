import { CommonErrors, Currency, Money, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { type z } from 'zod';

/** Parses untrusted input with a contract schema; failures carry every issue with its path. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): Result<z.output<S>, DomainError> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.ValidationFailed({
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    }),
  );
}

/** A money DTO in the expected currency (contracts already checked the digits). */
export function moneyFrom(
  dto: { readonly amount: string; readonly currency: string },
  currency: string,
  field: string,
): Result<Money, DomainError> {
  if (dto.currency.toUpperCase() !== currency || !Currency.isKnown(dto.currency)) {
    return err(CommonErrors.ValidationFailed({ field, reason: `must be in ${currency}` }));
  }
  return ok(Money.of(BigInt(dto.amount), currency));
}
