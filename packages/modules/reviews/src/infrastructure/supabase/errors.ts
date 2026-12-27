import { CommonErrors, defineError, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { type z } from 'zod';
import { INVOICE_REJECTION_REASONS, ReviewErrors } from '../../domain/errors';
import { type SupabaseResponse } from './client';

type Factory = (details: Record<string, unknown>) => DomainError;

/** SQL functions raise `CODE: detail`; the code maps onto a domain error and the rest becomes detail. */
const KNOWN_CODES: Readonly<Record<string, Factory>> = {
  UNAUTHENTICATED: (d) => CommonErrors.Unauthenticated(d),
  FORBIDDEN: (d) => CommonErrors.Forbidden(d),
  NOT_FOUND: (d) => CommonErrors.NotFound(d),
  VALIDATION_FAILED: (d) => CommonErrors.ValidationFailed(d),
  CONFLICT: (d) => CommonErrors.Conflict(d),
  INVALID_STATE_TRANSITION: (d) => CommonErrors.InvalidStateTransition(d),
  ...Object.fromEntries(
    Object.values(ReviewErrors).map((factory) => [
      factory.code,
      (d: Record<string, unknown>) => factory(d),
    ]),
  ),
};

export const RowShapeInvalid = defineError(
  'ROW_SHAPE_INVALID',
  'A database row did not match its schema',
);

/**
 * Maps a PostgREST error to a domain error. `REVIEW_INVOICE_NOT_ELIGIBLE: too_old` keeps the reason
 * in `details.reason` like the TypeScript check does; a unique violation on the live-review index is
 * `REVIEW_ALREADY_EXISTS`; Row Level Security denials are `FORBIDDEN`.
 */
export function mapSupabaseError(error: NonNullable<SupabaseResponse['error']>): DomainError {
  const match = /^([A-Z][A-Z0-9_]+)(?::\s*(.*))?$/s.exec(error.message.trim());
  const details: Record<string, unknown> = {
    message: error.message,
    ...(error.code ? { pgCode: error.code } : {}),
    ...(error.details ? { pgDetails: error.details } : {}),
  };
  if (match) {
    const code = match[1] ?? '';
    const detail = (match[2] ?? '').trim();
    const factory = KNOWN_CODES[code];
    if (factory) {
      const reason =
        code === ReviewErrors.InvoiceNotEligible.code &&
        (INVOICE_REJECTION_REASONS as readonly string[]).includes(detail)
          ? { reason: detail }
          : { detail };
      return factory({ ...details, ...reason });
    }
  }
  if (error.code === '23505') {
    return `${error.message} ${error.details ?? ''}`.includes('reviews_one_live_per_subject_idx')
      ? ReviewErrors.AlreadyReviewed(details)
      : CommonErrors.Conflict(details);
  }
  if (error.code === '42501') return CommonErrors.Forbidden(details);
  if (error.code === '28000') return CommonErrors.Unauthenticated(details);
  return CommonErrors.Unexpected(details);
}

/** Validates `data` with a row schema; a mismatch is a programming error surfaced as a Result. */
export function parseRow<S extends z.ZodType>(
  schema: S,
  data: unknown,
): Result<z.output<S>, DomainError> {
  const parsed = schema.safeParse(data);
  return parsed.success
    ? ok(parsed.data)
    : err(
        RowShapeInvalid({
          issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        }),
      );
}

/** Awaits a query or RPC and validates its single (possibly null) value. */
export async function one<S extends z.ZodType>(
  query: PromiseLike<SupabaseResponse>,
  schema: S,
): Promise<Result<z.output<S> | null, DomainError>> {
  const { data, error } = await query;
  if (error) return err(mapSupabaseError(error));
  if (data === null || data === undefined) return ok(null);
  return parseRow(schema, data);
}

/** Awaits a query or a set-returning RPC and validates every row. */
export async function many<S extends z.ZodType>(
  query: PromiseLike<SupabaseResponse>,
  schema: S,
): Promise<Result<z.output<S>[], DomainError>> {
  const { data, error } = await query;
  if (error) return err(mapSupabaseError(error));
  if (data === null || data === undefined) return ok([]);
  if (!Array.isArray(data)) return err(RowShapeInvalid({ reason: 'expected an array' }));
  const rows: z.output<S>[] = [];
  for (const row of data as unknown[]) {
    const parsed = parseRow(schema, row);
    if (!parsed.ok) return parsed;
    rows.push(parsed.value);
  }
  return ok(rows);
}

/** Like `one`, but a write that returns nothing is unexpected. */
export async function required<S extends z.ZodType>(
  query: PromiseLike<SupabaseResponse>,
  schema: S,
  what: string,
): Promise<Result<z.output<S>, DomainError>> {
  const row = await one(query, schema);
  if (!row.ok) return row;
  if (row.value === null)
    return err(CommonErrors.Unexpected({ message: `${what} returned no row` }));
  return ok(row.value);
}
