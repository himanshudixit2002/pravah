import { CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { type z } from 'zod';

/** Parses a use-case input with its contract schema; issues become `VALIDATION_FAILED` details. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): Result<z.output<S>> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.ValidationFailed({
      issues: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    }),
  );
}
