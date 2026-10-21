import { CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { type z } from 'zod';

/**
 * Use cases re-validate their input even though server actions already did: the module is also
 * called from Edge Functions and tests, and a `Result` is friendlier than a thrown ZodError.
 */
export function validateInput<S extends z.ZodType>(schema: S, input: unknown): Result<z.output<S>> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.ValidationFailed({
      issues: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    }),
  );
}
