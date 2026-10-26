import {
  CommonErrors,
  asId,
  err,
  ok,
  type AsyncResult,
  type DomainError,
  type IdGenerator,
  type Result,
  type UserId,
} from '@pravah/kernel';

export const JOB_SECRET_HEADER = 'x-job-secret';
export const CORRELATION_HEADER = 'x-correlation-id';

const STATUS_BY_CODE: Readonly<Record<string, number>> = {
  VALIDATION_FAILED: 400,
  JOB_REQUIRED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  FEATURE_NOT_IN_PLAN: 403,
  LIMIT_EXCEEDED: 403,
  NOT_FOUND: 404,
  JOB_NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  CONFLICT: 409,
  DUPLICATE_REQUEST: 409,
  INVALID_STATE_TRANSITION: 409,
  FUNCTION_MISCONFIGURED: 500,
  UNEXPECTED: 500,
};

/**
 * HTTP status of a domain error code. Module codes that are not listed are business-rule refusals
 * (422), except `*_NOT_FOUND` codes (404).
 */
export function statusFor(code: string): number {
  const known = STATUS_BY_CODE[code];
  if (known !== undefined) return known;
  return code.endsWith('_NOT_FOUND') ? 404 : 422;
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/**
 * The error envelope every function returns. Details are shown for client errors only: a server
 * error's details may hold SQL or provider messages that belong in the logs, not in a response.
 */
export function errorResponse(error: DomainError, correlationId: string): Response {
  const status = statusFor(error.code);
  const body = {
    ok: false,
    correlationId,
    error: {
      code: error.code,
      message: error.message,
      ...(status < 500 && Object.keys(error.details).length > 0 ? { details: error.details } : {}),
    },
  };
  return json(body, status);
}

/** Constant-time comparison, so response timing does not reveal how much of a secret matched. */
export function secretsMatch(provided: string, expected: string): boolean {
  const a = new TextEncoder().encode(provided);
  const b = new TextEncoder().encode(expected);
  let difference = a.length ^ b.length;
  for (let index = 0; index < b.length; index += 1) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

/** Functions pg_cron invokes refuse every request without the shared `X-Job-Secret`. */
export function requireJobSecret(request: Request, expected: string): Result<void> {
  const provided = request.headers.get(JOB_SECRET_HEADER);
  if (provided === null || !secretsMatch(provided, expected)) {
    return err(CommonErrors.Unauthenticated({ reason: 'missing or invalid X-Job-Secret' }));
  }
  return ok();
}

const CORRELATION_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

/** Keeps a caller's correlation id (web, mobile, pg_cron) when it is well formed, else mints one. */
export function correlationIdFor(request: Request, ids: IdGenerator): string {
  const supplied = request.headers.get(CORRELATION_HEADER);
  return supplied !== null && CORRELATION_ID_PATTERN.test(supplied)
    ? supplied
    : ids.next<'CorrelationId'>();
}

/** What a user-facing function learns about its caller once the JWT checked out. */
export interface AuthenticatedUser {
  readonly userId: UserId;
  readonly email: string | null;
  readonly phone: string | null;
  /** The raw bearer token, for a client that must act as the user (RLS applies). */
  readonly accessToken: string;
}

/** Port over Supabase Auth: `supabase.auth.getUser(jwt)` asks the auth server, so revoked sessions fail. */
export interface AccessTokenVerifier {
  getUser(jwt: string): Promise<{
    readonly data: {
      readonly user: {
        readonly id: string;
        readonly email?: string | undefined;
        readonly phone?: string | undefined;
      } | null;
    };
    readonly error: { readonly message: string } | null;
  }>;
}

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i;

/**
 * Verifies the caller of a user-facing function (mobile POS, claim and redeem flows). The gateway's
 * `verify_jwt` only proves the token was signed; the auth server also refuses signed-out sessions.
 */
export async function authenticateUser(
  request: Request,
  verifier: AccessTokenVerifier,
): AsyncResult<AuthenticatedUser> {
  const match = BEARER_PATTERN.exec(request.headers.get('authorization') ?? '');
  const token = match?.[1];
  if (token === undefined) {
    return err(CommonErrors.Unauthenticated({ reason: 'missing bearer token' }));
  }
  const { data, error } = await verifier.getUser(token);
  if (error !== null || data.user === null) {
    return err(CommonErrors.Unauthenticated({ reason: 'invalid or expired session' }));
  }
  return ok({
    userId: asId<'UserId'>(data.user.id),
    email: data.user.email ?? null,
    phone: data.user.phone ?? null,
    accessToken: token,
  });
}
