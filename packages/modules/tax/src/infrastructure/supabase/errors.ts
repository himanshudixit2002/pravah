import { CommonErrors, err, type DomainError, type Err } from '@pravah/kernel';
import { TaxErrors } from '../../domain/errors';
import { type SupabaseResponse } from './client';

/** SQL functions raise `CODE: message` (or a bare `CODE`); the code maps onto a domain error, the rest is detail. */
const KNOWN_CODES: Readonly<Record<string, (details: Record<string, unknown>) => DomainError>> = {
  UNAUTHENTICATED: (d) => CommonErrors.Unauthenticated(d),
  FORBIDDEN: (d) => CommonErrors.Forbidden(d),
  NOT_FOUND: (d) => CommonErrors.NotFound(d),
  VALIDATION_FAILED: (d) => CommonErrors.ValidationFailed(d),
  CONFLICT: (d) => CommonErrors.Conflict(d),
  ...Object.fromEntries(
    Object.values(TaxErrors).map((factory) => [
      factory.code,
      (d: Record<string, unknown>) => factory(d),
    ]),
  ),
};

export function mapSupabaseError(error: NonNullable<SupabaseResponse['error']>): DomainError {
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
  // Row Level Security denials surface as 42501; treat them as Forbidden rather than a crash.
  if (error.code === '42501') return CommonErrors.Forbidden(details);
  // The exclusion constraint on the rate schedule fires when a write bypasses the SQL function.
  if (error.code === '23P01') return TaxErrors.RateOverlap(details);
  return CommonErrors.Unexpected(details);
}

export function failed(error: NonNullable<SupabaseResponse['error']>): Err<DomainError> {
  return err(mapSupabaseError(error));
}
