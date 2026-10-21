/**
 * The slice of supabase-js this module touches, written as structural types so adapters can be
 * unit-tested with plain objects. Nothing here depends on a generated `Database` type.
 */

export interface PostgrestErrorLike {
  readonly message: string;
  readonly code?: string | undefined;
  readonly details?: string | null | undefined;
  readonly hint?: string | null | undefined;
}

export interface PostgrestResponse<T = unknown> {
  readonly data: T;
  readonly error: PostgrestErrorLike | null;
}

export interface FilterBuilderLike extends PromiseLike<PostgrestResponse> {
  select(columns?: string): FilterBuilderLike;
  eq(column: string, value: unknown): FilterBuilderLike;
  in(column: string, values: readonly unknown[]): FilterBuilderLike;
  is(column: string, value: boolean | null): FilterBuilderLike;
  order(column: string, options?: { ascending?: boolean }): FilterBuilderLike;
  limit(count: number): FilterBuilderLike;
  maybeSingle(): PromiseLike<PostgrestResponse>;
}

export interface QueryBuilderLike {
  select(columns?: string): FilterBuilderLike;
  update(values: Record<string, unknown>): FilterBuilderLike;
}

export interface SupabaseClientLike {
  from(table: string): QueryBuilderLike;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<PostgrestResponse>;
}

/**
 * What the Supabase repositories accept: a real `SupabaseClient` or a `SupabaseClientLike`. The
 * parameter types are `never` on purpose: a real client is assignable without TypeScript ever
 * instantiating its query-builder generics, which are too deep to compare structurally (TS2589).
 */
export interface IdentityClient {
  from(relation: never): unknown;
  rpc(fn: never, args?: never): unknown;
}

/**
 * Narrows by assertion; `supabase-repositories.test.ts` proves at runtime that a real client
 * exposes exactly the chain the repositories use.
 */
export function asClientLike(client: IdentityClient): SupabaseClientLike {
  return client as SupabaseClientLike;
}

// ---------------------------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------------------------

export interface AuthErrorLike {
  readonly message: string;
  readonly code?: string | undefined;
  readonly status?: number | undefined;
}

export interface AuthFactorLike {
  readonly id: string;
  readonly friendly_name?: string | undefined;
  readonly factor_type: string;
  readonly status: string;
  readonly created_at?: string | undefined;
}

export interface AuthUserLike {
  readonly id: string;
  readonly email?: string | undefined;
  readonly phone?: string | undefined;
  readonly email_confirmed_at?: string | undefined;
  readonly phone_confirmed_at?: string | undefined;
  readonly created_at?: string | undefined;
  readonly factors?: readonly AuthFactorLike[] | undefined;
}

export interface AuthSessionLike {
  readonly access_token: string;
  readonly refresh_token: string;
  readonly expires_at?: number | undefined;
  readonly expires_in?: number | undefined;
  readonly user: AuthUserLike;
}

export type AuthResult<T> = Promise<{ readonly data: T; readonly error: AuthErrorLike | null }>;

export interface AuthUserSession {
  readonly user: AuthUserLike | null;
  readonly session: AuthSessionLike | null;
}

type PasswordCredentialsLike =
  | { email: string; password: string; options?: SignUpOptionsLike }
  | { phone: string; password: string; options?: SignUpOptionsLike };

interface SignUpOptionsLike {
  emailRedirectTo?: string;
  data?: object;
  captchaToken?: string;
  channel?: 'sms' | 'whatsapp';
}

type PasswordlessCredentialsLike =
  | {
      email: string;
      options?: { emailRedirectTo?: string; shouldCreateUser?: boolean; captchaToken?: string };
    }
  | {
      phone: string;
      options?: { shouldCreateUser?: boolean; captchaToken?: string; channel?: 'sms' | 'whatsapp' };
    };

type VerifyOtpParamsLike =
  | { phone: string; token: string; type: 'sms' }
  | { email: string; token: string; type: 'email' | 'magiclink' };

export interface AuthMfaLike {
  enroll(params: { factorType: 'totp'; friendlyName?: string; issuer?: string }): AuthResult<{
    readonly id: string;
    readonly totp?: { readonly qr_code: string; readonly secret: string; readonly uri: string };
  } | null>;
  challengeAndVerify(params: { factorId: string; code: string }): AuthResult<{
    readonly access_token: string;
    readonly refresh_token: string;
    readonly expires_in: number;
    readonly user: AuthUserLike;
  } | null>;
  listFactors(): AuthResult<{ readonly all: readonly AuthFactorLike[] } | null>;
  unenroll(params: { factorId: string }): AuthResult<{ readonly id: string } | null>;
}

export interface AuthClientLike {
  signUp(credentials: PasswordCredentialsLike): AuthResult<AuthUserSession>;
  signInWithPassword(credentials: PasswordCredentialsLike): AuthResult<AuthUserSession>;
  signInWithOtp(credentials: PasswordlessCredentialsLike): AuthResult<unknown>;
  verifyOtp(params: VerifyOtpParamsLike): AuthResult<AuthUserSession>;
  signInWithOAuth(credentials: {
    provider: 'google';
    options?: { redirectTo?: string; scopes?: string; skipBrowserRedirect?: boolean };
  }): AuthResult<{ readonly url: string | null }>;
  signOut(options?: { scope?: 'global' | 'local' | 'others' }): Promise<{
    readonly error: AuthErrorLike | null;
  }>;
  getSession(): AuthResult<{ readonly session: AuthSessionLike | null }>;
  getUser(jwt?: string): AuthResult<{ readonly user: AuthUserLike | null }>;
  refreshSession(currentSession?: { refresh_token: string }): AuthResult<AuthUserSession>;
  readonly mfa: AuthMfaLike;
}

export interface AuthAdminClientLike {
  deleteUser(id: string, shouldSoftDelete?: boolean): AuthResult<unknown>;
}
