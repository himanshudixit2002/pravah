import { CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { type z } from 'zod';

/** Re-validates input at the use-case boundary; a bad shape is an expected failure, never a throw. */
export function parseInput<S extends z.ZodType>(schema: S, raw: unknown): Result<z.output<S>> {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.ValidationFailed({
      issues: parsed.error.issues.map((i) => `${i.path.join('.') || '$'}: ${i.message}`),
    }),
  );
}
