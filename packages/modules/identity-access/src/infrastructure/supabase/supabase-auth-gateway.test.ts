import { CommonErrors, FixedClock } from '@pravah/kernel';
import { type SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { IdentityErrors } from '../../domain/errors';
import {
  type AuthAdminClientLike,
  type AuthClientLike,
  type AuthErrorLike,
  type AuthSessionLike,
} from './client';
import { mapAuthError, mapPostgrestError } from './errors';
import { decodeJwtPayload, sessionIdFromTokens } from './jwt';
import { SupabaseAuthAdminGateway } from './supabase-auth-admin-gateway';
import { SupabaseAuthGateway } from './supabase-auth-gateway';

const USER_ID = 'aaaaaaaa-0000-4000-8000-000000000001';

function jwt(claims: Record<string, unknown>): string {
  const b64 = (s: string) => Buffer.from(s).toString('base64url');
  return `${b64('{"alg":"HS256"}')}.${b64(JSON.stringify(claims))}.sig`;
}

const session = (overrides: Partial<AuthSessionLike> = {}): AuthSessionLike => ({
  access_token: jwt({ sub: USER_ID, session_id: 'sess-123' }),
  refresh_token: 'refresh-1',
  expires_at: 1_800_000_000,
  user: {
    id: USER_ID,
    email: 'ravi@example.com',
    email_confirmed_at: '2026-04-01T09:00:00Z',
    created_at: '2026-03-01T09:00:00Z',
    factors: [
      { id: 'f1', factor_type: 'totp', status: 'verified', created_at: '2026-04-01T09:00:00Z' },
    ],
  },
  ...overrides,
});

const authError = (code: string, status = 400): AuthErrorLike => ({
  message: `provider says ${code}`,
  code,
  status,
});

interface Call {
  method: string;
  args: unknown[];
}

/** Records every call and answers with the scripted response for that method. */
function fakeAuth(responses: Partial<Record<string, unknown>>): {
  auth: AuthClientLike;
  calls: Call[];
} {
  const calls: Call[] = [];
  const answer =
    (method: string) =>
    (...args: unknown[]) => {
      calls.push({ method, args });
      return Promise.resolve(
        responses[method] ?? { data: { user: null, session: null }, error: null },
      );
    };
  const auth = {
    signUp: answer('signUp'),
    signInWithPassword: answer('signInWithPassword'),
    signInWithOtp: answer('signInWithOtp'),
    verifyOtp: answer('verifyOtp'),
    signInWithOAuth: answer('signInWithOAuth'),
    signOut: answer('signOut'),
    getSession: answer('getSession'),
    getUser: answer('getUser'),
    refreshSession: answer('refreshSession'),
    mfa: {
      enroll: answer('mfa.enroll'),
      challengeAndVerify: answer('mfa.challengeAndVerify'),
      listFactors: answer('mfa.listFactors'),
      unenroll: answer('mfa.unenroll'),
    },
  } as unknown as AuthClientLike;
  return { auth, calls };
}

const gateway = (
  responses: Partial<Record<string, unknown>>,
  options: { verify?: boolean } = {},
) => {
  const fake = fakeAuth(responses);
  return {
    ...fake,
    gateway: new SupabaseAuthGateway(fake.auth, {
      clock: new FixedClock('2026-04-01T09:00:00Z'),
      totpIssuer: 'Pravah',
      verifySessionWithServer: options.verify ?? false,
    }),
  };
};

type Assignable<A, B> = A extends B ? true : false;

describe('structural auth client types', () => {
  it('accept the real supabase auth client', () => {
    const ok: Assignable<SupabaseClient['auth'], AuthClientLike> = true;
    const admin: Assignable<SupabaseClient['auth']['admin'], AuthAdminClientLike> = true;
    expect(ok && admin).toBe(true);
  });
});

describe('jwt helpers', () => {
  it('decodes the payload and falls back when the claim is missing', () => {
    expect(decodeJwtPayload(jwt({ session_id: 's' }))).toEqual({ session_id: 's' });
    expect(decodeJwtPayload('not-a-jwt')).toBeNull();
    expect(decodeJwtPayload('a.!!!.c')).toBeNull();
    expect(decodeJwtPayload(`a.${Buffer.from('[1]').toString('base64url')}.c`)).toBeNull();
    expect(sessionIdFromTokens(jwt({ session_id: 'sess-9' }), 'r')).toBe('sess-9');
    expect(sessionIdFromTokens(jwt({ sub: 'x' }), 'refresh-token-value')).toBe(
      'rt:refresh-token-value',
    );
  });
});

describe('SupabaseAuthGateway', () => {
  it('maps sign-up arguments and the outcome', async () => {
    const g = gateway({
      signUp: { data: { user: session().user, session: session() }, error: null },
    });
    const result = await g.gateway.signUpWithPassword({
      credentials: { email: 'ravi@example.com', password: 'secret-pass' },
      displayName: 'Ravi',
      emailRedirectTo: 'https://app.test/cb',
      captchaToken: 'cap',
    });
    expect(g.calls[0]).toEqual({
      method: 'signUp',
      args: [
        {
          email: 'ravi@example.com',
          password: 'secret-pass',
          options: {
            emailRedirectTo: 'https://app.test/cb',
            captchaToken: 'cap',
            data: { display_name: 'Ravi' },
          },
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.user).toMatchObject({
      id: USER_ID,
      email: 'ravi@example.com',
      phone: null,
      mfaEnrolled: true,
    });
    expect(result.value.session?.sessionId).toBe('sess-123');
    expect(result.value.session?.expiresAt?.toISOString()).toBe('2027-01-15T08:00:00.000Z');
  });

  it('reports a pending confirmation as a null session and provider errors as domain errors', async () => {
    const pending = gateway({
      signUp: { data: { user: session().user, session: null }, error: null },
    });
    const result = await pending.gateway.signUpWithPassword({
      credentials: { phone: '+919876543210', password: 'p' },
    });
    expect(result.ok && result.value.session).toBeNull();
    const exists = gateway({
      signUp: { data: { user: null, session: null }, error: authError('user_already_exists', 422) },
    });
    const dup = await exists.gateway.signUpWithPassword({
      credentials: { email: 'a@b.co', password: 'p' },
    });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe(IdentityErrors.UserAlreadyExists.code);
    const empty = gateway({ signUp: { data: { user: null, session: null }, error: null } });
    const none = await empty.gateway.signUpWithPassword({
      credentials: { email: 'a@b.co', password: 'p' },
    });
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.error.code).toBe(IdentityErrors.AuthProviderError.code);
  });

  it('signs in, verifies OTPs and refreshes with the right calls', async () => {
    const g = gateway({
      signInWithPassword: { data: { user: session().user, session: session() }, error: null },
      verifyOtp: { data: { user: session().user, session: session() }, error: null },
      refreshSession: {
        data: { user: session().user, session: session({ refresh_token: 'refresh-2' }) },
        error: null,
      },
    });
    const signedIn = await g.gateway.signInWithPassword({ phone: '+919876543210', password: 'p' });
    expect(signedIn.ok && signedIn.value.user.id).toBe(USER_ID);
    expect(g.calls[0]?.args).toEqual([{ phone: '+919876543210', password: 'p' }]);
    const verified = await g.gateway.verifyOtp({
      phone: '+919876543210',
      token: '123456',
      type: 'sms',
    });
    expect(verified.ok).toBe(true);
    expect(g.calls[1]?.args).toEqual([{ phone: '+919876543210', token: '123456', type: 'sms' }]);
    const refreshed = await g.gateway.refreshSession('refresh-1');
    expect(refreshed.ok && refreshed.value.refreshToken).toBe('refresh-2');
    expect(g.calls[2]?.args).toEqual([{ refresh_token: 'refresh-1' }]);
    await g.gateway.refreshSession();
    expect(g.calls[3]?.args).toEqual([undefined]);
    const noSession = gateway({
      signInWithPassword: { data: { user: session().user, session: null }, error: null },
    });
    const unconfirmed = await noSession.gateway.signInWithPassword({
      email: 'a@b.co',
      password: 'p',
    });
    expect(unconfirmed.ok).toBe(false);
    if (!unconfirmed.ok) expect(unconfirmed.error.code).toBe(IdentityErrors.EmailNotConfirmed.code);
  });

  it('sends magic links and phone OTPs through signInWithOtp', async () => {
    const g = gateway({ signInWithOtp: { data: {}, error: null } });
    expect(
      (await g.gateway.sendMagicLink({ email: 'a@b.co', redirectTo: 'https://app.test/cb' })).ok,
    ).toBe(true);
    expect(g.calls[0]?.args).toEqual([
      { email: 'a@b.co', options: { emailRedirectTo: 'https://app.test/cb' } },
    ]);
    expect(
      (
        await g.gateway.sendPhoneOtp({
          phone: '+919876543210',
          channel: 'whatsapp',
          captchaToken: 'c',
        })
      ).ok,
    ).toBe(true);
    expect(g.calls[1]?.args).toEqual([
      { phone: '+919876543210', options: { channel: 'whatsapp', captchaToken: 'c' } },
    ]);
    const limited = gateway({
      signInWithOtp: { data: {}, error: authError('over_sms_send_rate_limit', 429) },
    });
    const result = await limited.gateway.sendPhoneOtp({ phone: '+919876543210' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe(IdentityErrors.RateLimited.code);
  });

  it('starts Google sign-in without redirecting the browser itself', async () => {
    const g = gateway({
      signInWithOAuth: {
        data: { provider: 'google', url: 'https://accounts.google.com/x' },
        error: null,
      },
    });
    const start = await g.gateway.signInWithGoogle({ redirectTo: 'https://app.test/cb' });
    expect(start).toEqual({ ok: true, value: { url: 'https://accounts.google.com/x' } });
    expect(g.calls[0]?.args).toEqual([
      {
        provider: 'google',
        options: { redirectTo: 'https://app.test/cb', skipBrowserRedirect: true },
      },
    ]);
    const noUrl = gateway({
      signInWithOAuth: { data: { provider: 'google', url: null }, error: null },
    });
    expect((await noUrl.gateway.signInWithGoogle({ redirectTo: 'https://app.test/cb' })).ok).toBe(
      false,
    );
  });

  it('signs out with the requested scope and ignores a missing session', async () => {
    const g = gateway({ signOut: { error: null } });
    expect((await g.gateway.signOut('others')).ok).toBe(true);
    expect(g.calls[0]?.args).toEqual([{ scope: 'others' }]);
    await g.gateway.signOut();
    expect(g.calls[1]?.args).toEqual([{ scope: 'local' }]);
    const missing = gateway({ signOut: { error: authError('session_not_found', 403) } });
    expect((await missing.gateway.signOut()).ok).toBe(true);
    const failing = gateway({ signOut: { error: authError('unexpected_failure', 500) } });
    expect((await failing.gateway.signOut()).ok).toBe(false);
  });

  it('reads the session, optionally confirming it with the server', async () => {
    const plain = gateway({ getSession: { data: { session: session() }, error: null } });
    const result = await plain.gateway.getSession();
    expect(result.ok && result.value?.sessionId).toBe('sess-123');
    expect(plain.calls.map((c) => c.method)).toEqual(['getSession']);

    const verified = gateway(
      {
        getSession: { data: { session: session() }, error: null },
        getUser: { data: { user: { ...session().user, email: 'fresh@example.com' } }, error: null },
      },
      { verify: true },
    );
    const trusted = await verified.gateway.getSession();
    expect(trusted.ok && trusted.value?.user.email).toBe('fresh@example.com');
    expect(verified.calls.map((c) => c.method)).toEqual(['getSession', 'getUser']);

    const rejected = gateway(
      {
        getSession: { data: { session: session() }, error: null },
        getUser: { data: { user: null }, error: authError('bad_jwt', 401) },
      },
      { verify: true },
    );
    expect(await rejected.gateway.getSession()).toEqual({ ok: true, value: null });
    const none = gateway({ getSession: { data: { session: null }, error: null } });
    expect(await none.gateway.getSession()).toEqual({ ok: true, value: null });
    const failing = gateway({
      getSession: { data: { session: null }, error: authError('unexpected_failure', 500) },
    });
    expect((await failing.gateway.getSession()).ok).toBe(false);
  });

  it('wraps the MFA API', async () => {
    const g = gateway({
      'mfa.enroll': {
        data: { id: 'f1', totp: { qr_code: '<svg/>', secret: 'S', uri: 'otpauth://x' } },
        error: null,
      },
      'mfa.challengeAndVerify': {
        data: {
          access_token: jwt({ session_id: 'sess-aal2' }),
          refresh_token: 'r2',
          expires_in: 3600,
          user: session().user,
        },
        error: null,
      },
      'mfa.listFactors': {
        data: {
          all: [
            {
              id: 'f1',
              factor_type: 'totp',
              status: 'verified',
              friendly_name: 'Phone',
              created_at: 'bad',
            },
          ],
        },
        error: null,
      },
      'mfa.unenroll': { data: { id: 'f1' }, error: null },
    });
    const enrolled = await g.gateway.enrollTotp('Phone');
    expect(enrolled).toEqual({
      ok: true,
      value: { factorId: 'f1', qrCodeSvg: '<svg/>', secret: 'S', uri: 'otpauth://x' },
    });
    expect(g.calls[0]?.args).toEqual([
      { factorType: 'totp', friendlyName: 'Phone', issuer: 'Pravah' },
    ]);
    const verified = await g.gateway.verifyTotp({ factorId: 'f1', code: '123456' });
    expect(verified.ok && verified.value.sessionId).toBe('sess-aal2');
    expect(verified.ok && verified.value.expiresAt?.toISOString()).toBe('2026-04-01T10:00:00.000Z');
    const factors = await g.gateway.listFactors();
    expect(factors).toEqual({
      ok: true,
      value: [
        { id: 'f1', type: 'totp', friendlyName: 'Phone', status: 'verified', createdAt: null },
      ],
    });
    expect((await g.gateway.unenrollFactor('f1')).ok).toBe(true);
    expect(g.calls[3]?.args).toEqual([{ factorId: 'f1' }]);

    const bad = gateway({
      'mfa.enroll': { data: { id: 'f1' }, error: null },
      'mfa.challengeAndVerify': { data: null, error: authError('mfa_verification_failed', 422) },
      'mfa.listFactors': { data: null, error: null },
      'mfa.unenroll': { data: null, error: authError('mfa_factor_not_found', 404) },
    });
    expect((await bad.gateway.enrollTotp()).ok).toBe(false);
    const wrong = await bad.gateway.verifyTotp({ factorId: 'f1', code: '000000' });
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.error.code).toBe(IdentityErrors.MfaCodeInvalid.code);
    expect(await bad.gateway.listFactors()).toEqual({ ok: true, value: [] });
    const gone = await bad.gateway.unenrollFactor('f1');
    expect(gone.ok).toBe(false);
    if (!gone.ok) expect(gone.error.code).toBe(IdentityErrors.MfaFactorNotFound.code);
    const nullVerify = gateway({ 'mfa.challengeAndVerify': { data: null, error: null } });
    expect((await nullVerify.gateway.verifyTotp({ factorId: 'f1', code: '1' })).ok).toBe(false);
  });

  it('derives expiry from expires_in when expires_at is absent and tolerates missing dates', async () => {
    const g = gateway({
      getSession: {
        data: {
          session: session({ expires_at: undefined, expires_in: 60, user: { id: USER_ID } }),
        },
        error: null,
      },
    });
    const result = await g.gateway.getSession();
    expect(result.ok && result.value?.expiresAt?.toISOString()).toBe('2026-04-01T09:01:00.000Z');
    expect(result.ok && result.value?.user).toMatchObject({
      email: null,
      emailVerifiedAt: null,
      createdAt: null,
      mfaEnrolled: false,
    });
    const none = gateway({
      getSession: {
        data: { session: session({ expires_at: undefined, expires_in: undefined }) },
        error: null,
      },
    });
    const bare = await none.gateway.getSession();
    expect(bare.ok && bare.value?.expiresAt).toBeNull();
  });
});

describe('SupabaseAuthAdminGateway', () => {
  it('soft-deletes and maps errors', async () => {
    const calls: unknown[] = [];
    const admin: AuthAdminClientLike = {
      deleteUser: (...args) => {
        calls.push(args);
        return Promise.resolve({ data: null, error: null });
      },
    };
    expect((await new SupabaseAuthAdminGateway(admin).deleteUser(USER_ID as never)).ok).toBe(true);
    expect(calls).toEqual([[USER_ID, true]]);
    const failing: AuthAdminClientLike = {
      deleteUser: () => Promise.resolve({ data: null, error: authError('user_not_found', 404) }),
    };
    const result = await new SupabaseAuthAdminGateway(failing).deleteUser(USER_ID as never);
    expect(result.ok).toBe(false);
  });
});

describe('error mapping', () => {
  it('maps provider codes to stable domain errors', () => {
    const cases: [string, string][] = [
      ['invalid_credentials', IdentityErrors.InvalidCredentials.code],
      ['email_exists', IdentityErrors.UserAlreadyExists.code],
      ['email_not_confirmed', IdentityErrors.EmailNotConfirmed.code],
      ['otp_expired', IdentityErrors.OtpInvalid.code],
      ['over_request_rate_limit', IdentityErrors.RateLimited.code],
      ['mfa_challenge_expired', IdentityErrors.MfaCodeInvalid.code],
      ['refresh_token_already_used', IdentityErrors.SessionMissing.code],
      ['weak_password', CommonErrors.ValidationFailed.code],
      ['something_new', IdentityErrors.AuthProviderError.code],
    ];
    for (const [code, expected] of cases) expect(mapAuthError(authError(code)).code).toBe(expected);
    expect(mapAuthError({ message: 'x', status: 429 }).code).toBe(IdentityErrors.RateLimited.code);
    expect(mapAuthError({ message: 'x', status: 401 }).code).toBe(
      IdentityErrors.SessionMissing.code,
    );
    expect(mapAuthError({ message: 'Invalid login credentials' }).code).toBe(
      IdentityErrors.InvalidCredentials.code,
    );
    expect(mapAuthError(authError('bad_json')).details.providerCode).toBe('bad_json');
  });

  it('maps SQL raise codes and Postgres errors', () => {
    expect(mapPostgrestError({ message: 'NOT_FOUND: session' }).code).toBe(
      CommonErrors.NotFound.code,
    );
    expect(mapPostgrestError({ message: 'FORBIDDEN: nope' }).code).toBe(
      CommonErrors.Forbidden.code,
    );
    expect(mapPostgrestError({ message: 'VALIDATION_FAILED: platform' }).code).toBe(
      CommonErrors.ValidationFailed.code,
    );
    expect(mapPostgrestError({ message: 'CONFLICT: version' }).code).toBe(
      CommonErrors.Conflict.code,
    );
    expect(mapPostgrestError({ message: 'IDENTITY_ACCOUNT_DELETED: gone' }).code).toBe(
      IdentityErrors.AccountDeleted.code,
    );
    expect(mapPostgrestError({ message: 'IDENTITY_PROFILE_NOT_FOUND: x' }).code).toBe(
      IdentityErrors.ProfileNotFound.code,
    );
    expect(mapPostgrestError({ message: 'UNAUTHENTICATED', code: '28000' }).code).toBe(
      CommonErrors.Unauthenticated.code,
    );
    expect(mapPostgrestError({ message: 'permission denied', code: '42501' }).code).toBe(
      CommonErrors.Forbidden.code,
    );
    const unknown = mapPostgrestError({ message: 'relation does not exist', code: '42P01' });
    expect(unknown.code).toBe(CommonErrors.Unexpected.code);
    expect(unknown.details).toEqual({ message: 'relation does not exist', pgCode: '42P01' });
  });
});
