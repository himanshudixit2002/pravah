import { CommonErrors, type DomainError } from '@pravah/kernel';
import { PaymentErrors } from '../../domain/errors';
import { type DbError } from './client';

type Factory = (details: Record<string, unknown>) => DomainError;

const KNOWN_CODES: ReadonlyMap<string, Factory> = new Map<string, Factory>([
  ...Object.values(CommonErrors).map((f): [string, Factory] => [f.code, (d) => f(d)]),
  ...Object.values(PaymentErrors).map((f): [string, Factory] => [f.code, (d) => f(d)]),
]);

const LEADING_CODE = /^([A-Z][A-Z0-9_]+)(?::\s*(.*))?$/s;

/**
 * SQL functions raise `'CODE: detail'`: the code selects the domain error and the rest becomes
 * `details.reason`. RLS denials (42501), missing sessions (28000) and unique violations (23505) map to
 * their common errors; anything else is `UNEXPECTED` with the database message kept for the logs.
 */
export function mapDbError(error: DbError): DomainError {
  const details: Record<string, unknown> = {
    message: error.message,
    ...(error.code ? { pgCode: error.code } : {}),
  };
  const match = LEADING_CODE.exec(error.message.trim());
  if (match) {
    const factory = KNOWN_CODES.get(match[1] ?? '');
    if (factory) return factory({ ...details, reason: match[2] ?? '' });
  }
  if (error.code === '42501') return CommonErrors.Forbidden(details);
  if (error.code === '28000') return CommonErrors.Unauthenticated(details);
  if (error.code === '23505') return CommonErrors.Conflict(details);
  return CommonErrors.Unexpected({
    ...details,
    details: error.details ?? null,
    hint: error.hint ?? null,
  });
}
