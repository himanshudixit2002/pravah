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
import { decodeReviewCursor, type ReviewCursor } from '../domain/review-cursor';
import { type ReviewSort } from '../domain/types';

/**
 * Use cases re-validate their input with the contract schema: server actions already did, but
 * mobile RPC paths and other modules call use cases directly. Issues are reported as
 * `VALIDATION_FAILED` with field paths.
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

export interface PageWindow {
  readonly page: PageRequest;
  readonly cursor: ReviewCursor | null;
}

/** Normalises the page size and decodes the cursor for the listing's sort. */
export function pageWindow(
  input: { readonly cursor?: string | null | undefined; readonly limit?: number | undefined },
  sort: ReviewSort,
): Result<PageWindow, DomainError> {
  const page = normalizePageRequest({ limit: input.limit, cursor: input.cursor });
  if (page.cursor === undefined) return ok({ page, cursor: null });
  const cursor = decodeReviewCursor(page.cursor, sort);
  return cursor.ok ? ok({ page, cursor: cursor.value }) : cursor;
}
