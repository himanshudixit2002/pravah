import { BillingErrors } from '@pravah/billing-plans';
import { IdentityErrors } from '@pravah/identity-access';
import {
  CommonErrors,
  isDomainError,
  type AsyncResult,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { OrganizationErrors } from '@pravah/organizations';
import type enIN from '../locales/en-IN.json';

/** Keys under `errors.*` in the catalogs that describe one failure (not the title/code labels). */
export type ErrorMessageKey = Exclude<keyof (typeof enIN)['errors'], 'title' | 'code'>;

/**
 * Error code -> catalog key. Codes are stable (CONVENTIONS §3), messages are not: the UI never
 * shows `DomainError.message`. Codes without an entry fall back to the generic message and still
 * show their code, so support can trace them.
 */
export const ERROR_MESSAGE_KEYS: Readonly<Record<string, ErrorMessageKey>> = {
  [CommonErrors.NotFound.code]: 'NOT_FOUND',
  [CommonErrors.Forbidden.code]: 'FORBIDDEN',
  [CommonErrors.Unauthenticated.code]: 'UNAUTHENTICATED',
  [CommonErrors.ValidationFailed.code]: 'VALIDATION_FAILED',
  [CommonErrors.Conflict.code]: 'CONFLICT',
  [CommonErrors.LimitExceeded.code]: 'LIMIT_EXCEEDED',
  [CommonErrors.FeatureNotInPlan.code]: 'FEATURE_NOT_IN_PLAN',
  [CommonErrors.InvalidStateTransition.code]: 'INVALID_STATE_TRANSITION',
  [CommonErrors.DuplicateRequest.code]: 'DUPLICATE_REQUEST',
  [CommonErrors.Unexpected.code]: 'UNEXPECTED',
  [IdentityErrors.InvalidCredentials.code]: 'INVALID_CREDENTIALS',
  [IdentityErrors.OtpInvalid.code]: 'OTP_INVALID',
  [IdentityErrors.OtpExpired.code]: 'OTP_EXPIRED',
  [IdentityErrors.MfaCodeInvalid.code]: 'MFA_CODE_INVALID',
  [IdentityErrors.MfaFactorNotFound.code]: 'MFA_FACTOR_NOT_FOUND',
  [IdentityErrors.RateLimited.code]: 'RATE_LIMITED',
  [IdentityErrors.SessionMissing.code]: 'SESSION_MISSING',
  [IdentityErrors.AccountDeleted.code]: 'ACCOUNT_DELETED',
  [IdentityErrors.EmailNotConfirmed.code]: 'EMAIL_NOT_CONFIRMED',
  [IdentityErrors.AuthProviderError.code]: 'AUTH_PROVIDER',
  [OrganizationErrors.OrganizationNotFound.code]: 'ORGANIZATION_NOT_FOUND',
  [OrganizationErrors.OrganizationClosed.code]: 'ORGANIZATION_CLOSED',
  [OrganizationErrors.MemberNotFound.code]: 'MEMBERSHIP_NOT_FOUND',
  [OrganizationErrors.InviteNotFound.code]: 'INVITE_INVALID',
  [OrganizationErrors.InviteInvalid.code]: 'INVITE_INVALID',
  [OrganizationErrors.InviteNotForUser.code]: 'INVITE_INVALID',
  [BillingErrors.SubscriptionPastDue.code]: 'SUBSCRIPTION_PAST_DUE',
};

/** Code used when a request never reached the server (no connection, DNS, timeout). */
export const NETWORK_ERROR_CODE = 'NETWORK';

/**
 * A domain failure carried through code that expects thrown `Error`s (TanStack Query, error
 * boundaries). Use cases return `Result`; `unwrap` converts at the edge.
 */
export class DomainFailure extends Error {
  constructor(readonly domainError: DomainError) {
    super(`${domainError.code}: ${domainError.message}`);
    this.name = 'DomainFailure';
  }
}

/** For query and mutation functions: the value, or a thrown `DomainFailure`. */
export function unwrap<T>(result: Result<T>): T {
  if (result.ok) return result.value;
  throw new DomainFailure(result.error);
}

export async function unwrapAsync<T>(pending: AsyncResult<T>): Promise<T> {
  return unwrap(await pending);
}

/** fetch() in React Native rejects with this TypeError when the request never left the device. */
function isNetworkFailure(error: unknown): boolean {
  return (
    error instanceof TypeError && /network request failed|failed to fetch/i.test(error.message)
  );
}

export function domainErrorOf(error: unknown): DomainError | null {
  if (error instanceof DomainFailure) return error.domainError;
  return isDomainError(error) ? error : null;
}

/** Stable code for any failure the UI may show: domain code, NETWORK, or UNEXPECTED. */
export function errorCodeOf(error: unknown): string {
  const domain = domainErrorOf(error);
  if (domain) return domain.code;
  return isNetworkFailure(error) ? NETWORK_ERROR_CODE : CommonErrors.Unexpected.code;
}

/** The catalog key for a failure; the screen renders `t(\`errors.${key}\`)`. */
export function errorMessageKey(error: unknown): ErrorMessageKey {
  const code = errorCodeOf(error);
  if (code === NETWORK_ERROR_CODE) return 'NETWORK';
  return ERROR_MESSAGE_KEYS[code] ?? 'UNEXPECTED';
}
