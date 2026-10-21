import { CommonErrors, type DomainError } from '@pravah/kernel';
import { auditErrorByCode } from '../domain/errors';
import { type RpcFailure } from './rpc-client';

const LEADING_CODE = /^([A-Z][A-Z0-9_]+)(?::\s*(.*))?$/s;

const COMMON_BY_CODE: Readonly<Record<string, (typeof CommonErrors)[keyof typeof CommonErrors]>> = {
  NOT_FOUND: CommonErrors.NotFound,
  FORBIDDEN: CommonErrors.Forbidden,
  UNAUTHENTICATED: CommonErrors.Unauthenticated,
  VALIDATION_FAILED: CommonErrors.ValidationFailed,
  CONFLICT: CommonErrors.Conflict,
  INVALID_STATE_TRANSITION: CommonErrors.InvalidStateTransition,
  DUPLICATE_REQUEST: CommonErrors.DuplicateRequest,
};

/** Postgres SQLSTATEs that mean "RLS or grants said no" rather than a bug. */
const PRIVILEGE_SQLSTATES = new Set(['42501']);

/**
 * SQL functions raise `'CODE: message'`; the leading code picks the domain error. Anything else
 * (network, unknown SQLSTATE) becomes `UNEXPECTED` with the raw failure in the details.
 */
export function mapRpcError(failure: RpcFailure): DomainError {
  const match = LEADING_CODE.exec(failure.message.trim());
  if (match) {
    const code = match[1] ?? '';
    const detail = match[2] ?? '';
    const factory = auditErrorByCode(code) ?? COMMON_BY_CODE[code];
    if (factory) return factory(detail.length > 0 ? { reason: detail } : undefined);
  }
  if (failure.code && PRIVILEGE_SQLSTATES.has(failure.code)) {
    return CommonErrors.Forbidden({ reason: failure.message });
  }
  return CommonErrors.Unexpected({
    message: failure.message,
    code: failure.code ?? null,
    details: failure.details ?? null,
    hint: failure.hint ?? null,
  });
}
