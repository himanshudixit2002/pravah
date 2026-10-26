import { CommonErrors, err, ok, type DomainError, type Result } from '@pravah/kernel';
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
