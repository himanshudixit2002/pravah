import { asId, err, ok, type AsyncResult, type Clock, type Result } from '@pravah/kernel';
import {
  type AuthSession,
  type AuthUser,
  type MfaFactor,
  type MfaFactorType,
  type SignOutScope,
  type TotpEnrollment,
} from '../../domain/auth';
import { IdentityErrors } from '../../domain/errors';
import {
  type AuthGateway,
  type MagicLinkInput,
  type OAuthStart,
  type PasswordCredentials,
  type PhoneOtpInput,
  type SignUpInput,
  type SignUpOutcome,
  type VerifyOtpInput,
} from '../../domain/ports';
import {
  type AuthClientLike,
  type AuthErrorLike,
  type AuthFactorLike,
  type AuthSessionLike,
  type AuthUserLike,
} from './client';
import { mapAuthError } from './errors';
import { sessionIdFromTokens } from './jwt';

export interface SupabaseAuthGatewayOptions {
  readonly clock: Clock;
  /** Shown in authenticator apps next to the account. */
  readonly totpIssuer?: string | undefined;
  /**
   * On the server the session comes from a cookie the client wrote, so `getSession` also asks the
   * auth server to confirm the user before trusting it. Leave off in the browser and on mobile.
   */
  readonly verifySessionWithServer?: boolean | undefined;
}

const MFA_TYPES: readonly MfaFactorType[] = ['totp', 'phone', 'webauthn'];

/** `AuthGateway` over `supabase.auth`. Pure mapping; every provider error becomes a domain error. */
export class SupabaseAuthGateway implements AuthGateway {
  constructor(
    private readonly auth: AuthClientLike,
    private readonly options: SupabaseAuthGatewayOptions,
  ) {}

  async signUpWithPassword(input: SignUpInput): AsyncResult<SignUpOutcome> {
    const options = {
      ...(input.emailRedirectTo === undefined ? {} : { emailRedirectTo: input.emailRedirectTo }),
      ...(input.captchaToken === undefined ? {} : { captchaToken: input.captchaToken }),
      ...(input.displayName === undefined ? {} : { data: { display_name: input.displayName } }),
    };
    const { data, error } = await this.auth.signUp({ ...input.credentials, options });
    if (error) return err(mapAuthError(error));
    if (data.user === null)
      return err(IdentityErrors.AuthProviderError({ reason: 'no user returned' }));
    return ok({
      user: this.toUser(data.user),
      session: data.session === null ? null : this.toSession(data.session),
    });
  }

  async signInWithPassword(credentials: PasswordCredentials): AsyncResult<AuthSession> {
    const { data, error } = await this.auth.signInWithPassword(credentials);
    return this.requireSession(data.session, error);
  }

  async sendMagicLink(input: MagicLinkInput): AsyncResult<void> {
    const { error } = await this.auth.signInWithOtp({
      email: input.email,
      options: {
        ...(input.redirectTo === undefined ? {} : { emailRedirectTo: input.redirectTo }),
        ...(input.captchaToken === undefined ? {} : { captchaToken: input.captchaToken }),
      },
    });
    return error ? err(mapAuthError(error)) : ok();
  }

  async sendPhoneOtp(input: PhoneOtpInput): AsyncResult<void> {
    const { error } = await this.auth.signInWithOtp({
      phone: input.phone,
      options: {
        ...(input.channel === undefined ? {} : { channel: input.channel }),
        ...(input.captchaToken === undefined ? {} : { captchaToken: input.captchaToken }),
      },
    });
    return error ? err(mapAuthError(error)) : ok();
  }

  async verifyOtp(input: VerifyOtpInput): AsyncResult<AuthSession> {
    const { data, error } = await this.auth.verifyOtp(input);
    return this.requireSession(data.session, error);
  }

  async signInWithGoogle(input: { redirectTo: string }): AsyncResult<OAuthStart> {
    const { data, error } = await this.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: input.redirectTo, skipBrowserRedirect: true },
    });
    if (error) return err(mapAuthError(error));
    if (data.url === null) return err(IdentityErrors.AuthProviderError({ reason: 'no OAuth url' }));
    return ok({ url: data.url });
  }

  async signOut(scope: SignOutScope = 'local'): AsyncResult<void> {
    const { error } = await this.auth.signOut({ scope });
    // A missing session on sign-out is not a failure: the user is signed out either way.
    if (error && mapAuthError(error).code !== IdentityErrors.SessionMissing.code) {
      return err(mapAuthError(error));
    }
    return ok();
  }

  async getSession(): AsyncResult<AuthSession | null> {
    const { data, error } = await this.auth.getSession();
    if (error) return err(mapAuthError(error));
    if (data.session === null) return ok(null);
    if (!this.options.verifySessionWithServer) return ok(this.toSession(data.session));
    const verified = await this.auth.getUser(data.session.access_token);
    if (verified.error || verified.data.user === null) return ok(null);
    return ok(this.toSession({ ...data.session, user: verified.data.user }));
  }

  async refreshSession(refreshToken?: string): AsyncResult<AuthSession> {
    const { data, error } = await this.auth.refreshSession(
      refreshToken === undefined ? undefined : { refresh_token: refreshToken },
    );
    return this.requireSession(data.session, error);
  }

  async enrollTotp(friendlyName?: string): AsyncResult<TotpEnrollment> {
    const { data, error } = await this.auth.mfa.enroll({
      factorType: 'totp',
      ...(friendlyName === undefined ? {} : { friendlyName }),
      ...(this.options.totpIssuer === undefined ? {} : { issuer: this.options.totpIssuer }),
    });
    if (error) return err(mapAuthError(error));
    if (data?.totp === undefined) {
      return err(IdentityErrors.AuthProviderError({ reason: 'no TOTP enrolment returned' }));
    }
    return ok({
      factorId: data.id,
      qrCodeSvg: data.totp.qr_code,
      secret: data.totp.secret,
      uri: data.totp.uri,
    });
  }

  async verifyTotp(input: { factorId: string; code: string }): AsyncResult<AuthSession> {
    const { data, error } = await this.auth.mfa.challengeAndVerify(input);
    if (error) return err(mapAuthError(error));
    if (data === null) return err(IdentityErrors.MfaCodeInvalid());
    return ok(
      this.toSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_in: data.expires_in,
        user: data.user,
      }),
    );
  }

  async listFactors(): AsyncResult<readonly MfaFactor[]> {
    const { data, error } = await this.auth.mfa.listFactors();
    if (error) return err(mapAuthError(error));
    return ok((data?.all ?? []).map(toFactor));
  }

  async unenrollFactor(factorId: string): AsyncResult<void> {
    const { error } = await this.auth.mfa.unenroll({ factorId });
    return error ? err(mapAuthError(error)) : ok();
  }

  private requireSession(
    session: AuthSessionLike | null,
    error: AuthErrorLike | null,
  ): Result<AuthSession> {
    if (error) return err(mapAuthError(error));
    if (session === null) return err(IdentityErrors.EmailNotConfirmed({ reason: 'no session' }));
    return ok(this.toSession(session));
  }

  private toSession(session: AuthSessionLike): AuthSession {
    const expiresAt =
      session.expires_at !== undefined
        ? new Date(session.expires_at * 1000)
        : session.expires_in !== undefined
          ? new Date(this.options.clock.now().getTime() + session.expires_in * 1000)
          : null;
    return {
      sessionId: sessionIdFromTokens(session.access_token, session.refresh_token),
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      expiresAt,
      user: this.toUser(session.user),
    };
  }

  private toUser(user: AuthUserLike): AuthUser {
    return {
      id: asId<'UserId'>(user.id),
      email: user.email ?? null,
      phone: user.phone ?? null,
      emailVerifiedAt: toDate(user.email_confirmed_at),
      phoneVerifiedAt: toDate(user.phone_confirmed_at),
      createdAt: toDate(user.created_at),
      mfaEnrolled: (user.factors ?? []).some((f) => f.status === 'verified'),
    };
  }
}

function toDate(value: string | undefined): Date | null {
  if (value === undefined) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toFactor(factor: AuthFactorLike): MfaFactor {
  const type = MFA_TYPES.find((t) => t === factor.factor_type) ?? 'totp';
  return {
    id: factor.id,
    type,
    friendlyName: factor.friendly_name ?? null,
    status: factor.status === 'verified' ? 'verified' : 'unverified',
    createdAt: toDate(factor.created_at),
  };
}
