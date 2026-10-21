import { defineError } from '@pravah/kernel';

/**
 * Stable error codes for identity-access. The UI translates codes, never messages; keep codes
 * unchanged once shipped.
 */
export const IdentityErrors = {
  InvalidCredentials: defineError(
    'IDENTITY_INVALID_CREDENTIALS',
    'The email, phone or password is incorrect',
  ),
  UserAlreadyExists: defineError(
    'IDENTITY_USER_ALREADY_EXISTS',
    'An account with this email or phone already exists',
  ),
  EmailNotConfirmed: defineError(
    'IDENTITY_EMAIL_NOT_CONFIRMED',
    'Confirm your email address before signing in',
  ),
  OtpInvalid: defineError('IDENTITY_OTP_INVALID', 'The code is incorrect'),
  OtpExpired: defineError('IDENTITY_OTP_EXPIRED', 'The code has expired; request a new one'),
  MfaCodeInvalid: defineError('IDENTITY_MFA_CODE_INVALID', 'The authenticator code is incorrect'),
  MfaFactorNotFound: defineError(
    'IDENTITY_MFA_FACTOR_NOT_FOUND',
    'That two-factor method is not set up',
  ),
  SessionMissing: defineError('IDENTITY_SESSION_MISSING', 'You are not signed in'),
  RateLimited: defineError('IDENTITY_RATE_LIMITED', 'Too many attempts; try again shortly'),
  AuthProviderError: defineError(
    'IDENTITY_AUTH_PROVIDER_ERROR',
    'The sign-in service is unavailable; try again',
  ),
  ProfileNotFound: defineError('IDENTITY_PROFILE_NOT_FOUND', 'User profile not found'),
  SessionNotFound: defineError('IDENTITY_SESSION_NOT_FOUND', 'Session not found'),
  AccountDeleted: defineError('IDENTITY_ACCOUNT_DELETED', 'This account has been deleted'),
  ContactNotVerified: defineError(
    'IDENTITY_CONTACT_NOT_VERIFIED',
    'Verify your phone number or email first',
  ),
  UnsupportedLocale: defineError('IDENTITY_UNSUPPORTED_LOCALE', 'That language is not supported'),
  InvalidTimezone: defineError('IDENTITY_INVALID_TIMEZONE', 'That timezone is not recognised'),
  DataExportJobNotFound: defineError(
    'IDENTITY_DATA_EXPORT_JOB_NOT_FOUND',
    'Data export request not found',
  ),
  ExportContributorFailed: defineError(
    'IDENTITY_EXPORT_CONTRIBUTOR_FAILED',
    'Part of the data export could not be gathered',
  ),
} as const;
