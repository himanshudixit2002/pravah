import { CommonErrors, type DomainError } from '@pravah/kernel';
import { IdentityErrors } from '../../domain/errors';
import { type AuthErrorLike, type PostgrestErrorLike } from './client';

/**
 * SQL functions raise `'CODE: message'`; the leading code selects the domain error. Postgres' own
 * codes (RLS denial, permission denied) and anything unknown become `Unexpected` with the message
 * kept in details for the logs.
 */
export function mapPostgrestError(error: PostgrestErrorLike): DomainError {
  const match = /^([A-Z][A-Z0-9_]+):\s*(.*)$/s.exec(error.message);
  const code = match?.[1] ?? '';
  const detail = { message: match?.[2] ?? error.message, pgCode: error.code ?? null };
  switch (code) {
    case 'UNAUTHENTICATED':
      return CommonErrors.Unauthenticated(detail);
    case 'FORBIDDEN':
      return CommonErrors.Forbidden(detail);
    case 'NOT_FOUND':
      return CommonErrors.NotFound(detail);
    case 'VALIDATION_FAILED':
      return CommonErrors.ValidationFailed(detail);
    case 'CONFLICT':
      return CommonErrors.Conflict(detail);
    case 'INVALID_STATE_TRANSITION':
      return CommonErrors.InvalidStateTransition(detail);
    case 'IDENTITY_ACCOUNT_DELETED':
      return IdentityErrors.AccountDeleted(detail);
    case 'IDENTITY_PROFILE_NOT_FOUND':
      return IdentityErrors.ProfileNotFound(detail);
    case 'IDENTITY_SESSION_NOT_FOUND':
      return IdentityErrors.SessionNotFound(detail);
    default:
      // 42501 is insufficient_privilege: a security definer function the role may not execute.
      if (error.code === '42501') return CommonErrors.Forbidden(detail);
      if (error.message.startsWith('UNAUTHENTICATED')) return CommonErrors.Unauthenticated(detail);
      return CommonErrors.Unexpected(detail);
  }
}

const RATE_LIMIT_CODES = new Set([
  'over_request_rate_limit',
  'over_email_send_rate_limit',
  'over_sms_send_rate_limit',
]);
const SESSION_CODES = new Set([
  'session_not_found',
  'session_expired',
  'refresh_token_not_found',
  'refresh_token_already_used',
  'bad_jwt',
  'no_authorization',
  'not_authenticated',
]);
const EXISTS_CODES = new Set(['user_already_exists', 'email_exists', 'phone_exists']);

/** Supabase Auth error codes (`AuthError.code`) to stable domain errors. */
export function mapAuthError(error: AuthErrorLike): DomainError {
  const detail = {
    providerCode: error.code ?? null,
    status: error.status ?? null,
    message: error.message,
  };
  const code = error.code ?? '';
  if (code === 'invalid_credentials' || code === 'user_not_found') {
    return IdentityErrors.InvalidCredentials(detail);
  }
  if (EXISTS_CODES.has(code)) return IdentityErrors.UserAlreadyExists(detail);
  if (code === 'email_not_confirmed') return IdentityErrors.EmailNotConfirmed(detail);
  // GoTrue answers a wrong or stale OTP with the same code; the UI copy covers both.
  if (code === 'otp_expired' || code === 'otp_disabled') return IdentityErrors.OtpInvalid(detail);
  if (RATE_LIMIT_CODES.has(code) || error.status === 429) return IdentityErrors.RateLimited(detail);
  if (code === 'mfa_verification_failed' || code === 'mfa_challenge_expired') {
    return IdentityErrors.MfaCodeInvalid(detail);
  }
  if (code === 'mfa_factor_not_found') return IdentityErrors.MfaFactorNotFound(detail);
  if (SESSION_CODES.has(code) || error.status === 401) return IdentityErrors.SessionMissing(detail);
  if (code === 'weak_password' || code === 'validation_failed' || code === 'bad_json') {
    return CommonErrors.ValidationFailed(detail);
  }
  if (/invalid login credentials/i.test(error.message)) {
    return IdentityErrors.InvalidCredentials(detail);
  }
  return IdentityErrors.AuthProviderError(detail);
}
