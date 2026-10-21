import { CommonErrors, type DomainError } from '@pravah/kernel';
import { BILLING_ERROR_CODES, BillingErrors, type BillingErrorCode } from '../../domain/errors';
import { type DbError } from './client';

const COMMON_BY_CODE: Readonly<Record<string, (details: Record<string, unknown>) => DomainError>> =
  {
    NOT_FOUND: CommonErrors.NotFound,
    FORBIDDEN: CommonErrors.Forbidden,
    UNAUTHENTICATED: CommonErrors.Unauthenticated,
    VALIDATION_FAILED: CommonErrors.ValidationFailed,
    CONFLICT: CommonErrors.Conflict,
    LIMIT_EXCEEDED: CommonErrors.LimitExceeded,
    FEATURE_NOT_IN_PLAN: CommonErrors.FeatureNotInPlan,
    INVALID_STATE_TRANSITION: CommonErrors.InvalidStateTransition,
    DUPLICATE_REQUEST: CommonErrors.DuplicateRequest,
  };

const BILLING_BY_CODE = new Map<
  BillingErrorCode,
  (details: Record<string, unknown>) => DomainError
>(Object.values(BillingErrors).map((factory) => [factory.code, factory]));

const LEADING_CODE = /^([A-Z][A-Z0-9_]+)(?::\s*(.*))?$/s;

/**
 * SQL functions raise `'CODE: message'`; the leading code selects the domain error and the rest
 * becomes `details.message`. Anything else (network, RLS, constraint violations) is `UNEXPECTED`.
 */
export function mapDbError(error: DbError): DomainError {
  const match = LEADING_CODE.exec(error.message.trim());
  if (match) {
    const code = match[1] ?? '';
    const message = match[2] ?? '';
    const details = message === '' ? {} : { message };
    if ((BILLING_ERROR_CODES as readonly string[]).includes(code)) {
      const factory = BILLING_BY_CODE.get(code as BillingErrorCode);
      if (factory) return factory(details);
    }
    const common = COMMON_BY_CODE[code];
    if (common) return common(details);
  }
  return CommonErrors.Unexpected({
    message: error.message,
    code: error.code ?? null,
    details: error.details ?? null,
    hint: error.hint ?? null,
  });
}
