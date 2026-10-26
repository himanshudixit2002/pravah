import {
  CommonErrors,
  err,
  isUuid,
  type DomainError,
  type Err,
  type ErrorFactory,
} from '@pravah/kernel';
import { CustomerErrors } from '../../domain/errors';
import { type SupabaseResponse } from './client';

type Factory = (details: Record<string, unknown>) => DomainError;

/** SQL functions raise `CODE: message`; the code maps onto a domain error and the rest becomes detail. */
const KNOWN_CODES: Readonly<Record<string, Factory>> = {
  UNAUTHENTICATED: (d) => CommonErrors.Unauthenticated(d),
  FORBIDDEN: (d) => CommonErrors.Forbidden(d),
  NOT_FOUND: (d) => CommonErrors.NotFound(d),
  VALIDATION_FAILED: (d) => CommonErrors.ValidationFailed(d),
  CONFLICT: (d) => CommonErrors.Conflict(d),
  INVALID_STATE_TRANSITION: (d) => CommonErrors.InvalidStateTransition(d),
  ...Object.fromEntries(
    Object.values(CustomerErrors).map((factory) => [
      factory.code,
      (d: Record<string, unknown>) => factory(d),
    ]),
  ),
};

export interface MapErrorOptions {
  /** What a unique-index violation (`23505`) means for this write; defaults to `CUSTOMER_DUPLICATE`. */
  readonly unique?: ErrorFactory<string> | undefined;
  /** What a foreign-key violation (`23503`) means for this write; unexpected unless named. */
  readonly foreignKey?: ErrorFactory<string> | undefined;
}

export function mapSupabaseError(
  error: NonNullable<SupabaseResponse['error']>,
  options: MapErrorOptions = {},
): DomainError {
  const match = /^([A-Z_]+)(?::\s*(.*))?$/s.exec(error.message);
  const details: Record<string, unknown> = {
    message: error.message,
    ...(error.code ? { pgCode: error.code } : {}),
    ...(error.details ? { pgDetails: error.details } : {}),
  };
  if (match) {
    const code = match[1] ?? '';
    const reason = match[2] ?? '';
    const factory = KNOWN_CODES[code];
    if (factory) {
      // `customers_create` raises `CUSTOMER_DUPLICATE: <existing id>` so callers can offer the match.
      const existing =
        code === 'CUSTOMER_DUPLICATE' && isUuid(reason) ? { existingCustomerId: reason } : {};
      return factory({ ...details, reason, ...existing });
    }
  }
  // Row Level Security denials surface as 42501; unique partial indexes as 23505; composite foreign
  // keys (a row hung off another tenant's customer) as 23503.
  if (error.code === '42501') return CommonErrors.Forbidden(details);
  if (error.code === '28000') return CommonErrors.Unauthenticated(details);
  if (error.code === '23505') return (options.unique ?? CustomerErrors.Duplicate)(details);
  const foreignKey = error.code === '23503' ? options.foreignKey : undefined;
  return foreignKey === undefined ? CommonErrors.Unexpected(details) : foreignKey(details);
}

export function failed(
  error: NonNullable<SupabaseResponse['error']>,
  options: MapErrorOptions = {},
): Err<DomainError> {
  return err(mapSupabaseError(error, options));
}
