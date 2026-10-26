import {
  CommonErrors,
  err,
  normalizePageRequest,
  ok,
  type DomainError,
  type PageRequest,
  type Result,
} from '@pravah/kernel';
import { type z } from 'zod';

/**
 * Use cases re-validate their input with the contract schema: server actions already did, but
 * mobile RPC paths and other modules (reviews calling `ReportContent`) call use cases directly.
 * Issues come back as `VALIDATION_FAILED` with field paths.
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

/** Keyset page request from the contract fields (`limit` 1-100, opaque `cursor`). */
export function pageRequestOf(input: {
  readonly limit?: number | undefined;
  readonly cursor?: string | null | undefined;
}): PageRequest {
  return normalizePageRequest({ limit: input.limit, cursor: input.cursor ?? undefined });
}
