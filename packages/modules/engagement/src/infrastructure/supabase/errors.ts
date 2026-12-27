import { CommonErrors, defineError, type DomainError } from '@pravah/kernel';
import { EngagementErrors } from '../../domain/errors';

type Factory = (details: Record<string, unknown>) => DomainError;

export const RowShapeInvalid = defineError(
  'ROW_SHAPE_INVALID',
  'A database row did not match its schema',
);

export function rowShapeInvalid(issues: readonly string[]): DomainError {
  return RowShapeInvalid({ issues });
}

/** SQL functions raise `CODE: detail`; the code maps onto the domain error, the rest becomes detail. */
const KNOWN_CODES: Readonly<Record<string, Factory>> = {
  UNAUTHENTICATED: (d) => CommonErrors.Unauthenticated(d),
  FORBIDDEN: (d) => CommonErrors.Forbidden(d),
  NOT_FOUND: (d) => CommonErrors.NotFound(d),
  VALIDATION_FAILED: (d) => CommonErrors.ValidationFailed(d),
  CONFLICT: (d) => CommonErrors.Conflict(d),
  INVALID_STATE_TRANSITION: (d) => CommonErrors.InvalidStateTransition(d),
  ...Object.fromEntries(
    Object.values(EngagementErrors).map((factory) => [
      factory.code,
      (d: Record<string, unknown>) => factory(d),
    ]),
  ),
};

export function mapSupabaseError(error: {
  readonly message: string;
  readonly code?: string;
  readonly details?: string;
}): DomainError {
  const match = /^([A-Z_]+)(?::\s*(.*))?$/s.exec(error.message);
  const details: Record<string, unknown> = {
    message: error.message,
    ...(error.code ? { pgCode: error.code } : {}),
    ...(error.details ? { pgDetails: error.details } : {}),
  };
  if (match) {
    const factory = KNOWN_CODES[match[1] ?? ''];
    if (factory) return factory({ ...details, reason: match[2] ?? '' });
  }
  // RLS and revoked privileges (42501), unique indexes (23505), composite foreign keys that refuse a
  // row hung off another tenant's record (23503).
  if (error.code === '42501') return CommonErrors.Forbidden(details);
  if (error.code === '28000') return CommonErrors.Unauthenticated(details);
  if (error.code === '23505') return CommonErrors.Conflict(details);
  if (error.code === '23503')
    return CommonErrors.ValidationFailed({
      ...details,
      reason: 'references a record of another business or one that does not exist',
    });
  return CommonErrors.Unexpected(details);
}
