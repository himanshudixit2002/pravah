import {
  err,
  ok,
  type AsyncResult,
  type Clock,
  type IdGenerator,
  type UserId,
} from '@pravah/kernel';
import {
  type AuthSession,
  type AuthUser,
  type MfaFactor,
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
import { MockAuthStore, type MockUser } from './mock-auth-store';

/** The OTP and TOTP code the mock accepts, matching Supabase's local `auth.sms.test_otp` setup. */
export const MOCK_FIXED_OTP = '123456';

export interface MockAuthGatewayOptions {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly fixedOtp?: string | undefined;
  /** Mirrors "Confirm email" / "Confirm phone" being on: sign-up returns no session until verified. */
  readonly requireConfirmation?: boolean | undefined;
  readonly sessionTtlMs?: number | undefined;
  readonly otpTtlMs?: number | undefined;
  /** Fired when a user is created or changed, the way the `auth.users` triggers fire in Postgres. */
  readonly onUserChanged?: ((user: AuthUser) => void) | undefined;
}

export interface SeedUserInput {
  readonly id?: UserId | undefined;
  readonly email?: string | null | undefined;
  readonly phone?: string | null | undefined;
  readonly password?: string | null | undefined;
  readonly emailVerified?: boolean | undefined;
  readonly phoneVerified?: boolean | undefined;
}

const DEFAULT_SESSION_TTL_MS = 60 * 60 * 1000;
const DEFAULT_OTP_TTL_MS = 10 * 60 * 1000;

/**
 * In-memory identity provider for tests and the demo. Deterministic (injected clock and ids), fixed
 * OTP `123456`, no network. Secrets live only in this object and only for the test's lifetime.
 */
export class MockAuthGateway implements AuthGateway {
  readonly sentMagicLinks: MagicLinkInput[] = [];
  readonly sentOtps: PhoneOtpInput[] = [];
  private readonly store: MockAuthStore;
  private readonly fixedOtp: string;
  private readonly requireConfirmation: boolean;
  private readonly otpTtlMs: number;

  constructor(private readonly options: MockAuthGatewayOptions) {
    this.store = new MockAuthStore(
      options.clock,
      options.ids,
      options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS,
    );
    this.fixedOtp = options.fixedOtp ?? MOCK_FIXED_OTP;
    this.requireConfirmation = options.requireConfirmation ?? false;
    this.otpTtlMs = options.otpTtlMs ?? DEFAULT_OTP_TTL_MS;
  }

  // -------------------------------------------------------------------------------------------
  // Test helpers
  // -------------------------------------------------------------------------------------------

  seedUser(input: SeedUserInput): AuthUser {
    const now = this.options.clock.now();
    const user = this.store.createUser({
      id: input.id,
      email: input.email ?? null,
      phone: input.phone ?? null,
      password: input.password,
      emailVerifiedAt: (input.emailVerified ?? true) && input.email ? now : null,
      phoneVerifiedAt: (input.phoneVerified ?? true) && input.phone ? now : null,
    });
    return this.notify(user);
  }

  /** Simulates the provider redirecting back after Google consent for `email`. */
  completeGoogleSignIn(email: string): AuthSession {
    const user =
      this.store.findByContact(email, null) ?? this.store.createUser({ email, phone: null });
    user.emailVerifiedAt ??= this.options.clock.now();
    this.notify(user);
    return this.store.openSession(user);
  }

  /** What `AuthAdminGateway.deleteUser` does at the provider. */
  softDeleteUser(userId: UserId): void {
    this.store.softDelete(userId);
  }

  userById(userId: UserId): AuthUser | null {
    const user = this.store.users.get(userId);
    return user === undefined ? null : this.store.toAuthUser(user);
  }

  get currentSessionId(): string | null {
    return this.store.current?.sessionId ?? null;
  }

  // -------------------------------------------------------------------------------------------
  // AuthGateway
  // -------------------------------------------------------------------------------------------

  signUpWithPassword(input: SignUpInput): AsyncResult<SignUpOutcome> {
    const contact = contactOf(input.credentials);
    if (this.store.findByContact(contact.email, contact.phone) !== null) {
      return Promise.resolve(err(IdentityErrors.UserAlreadyExists()));
    }
    const now = this.options.clock.now();
    const user = this.store.createUser({
      ...contact,
      password: input.credentials.password,
      emailVerifiedAt: !this.requireConfirmation && contact.email !== null ? now : null,
      phoneVerifiedAt: !this.requireConfirmation && contact.phone !== null ? now : null,
    });
    this.notify(user);
    const session = this.requireConfirmation ? null : this.store.openSession(user);
    return Promise.resolve(ok({ user: this.store.toAuthUser(user), session }));
  }

  signInWithPassword(credentials: PasswordCredentials): AsyncResult<AuthSession> {
    const contact = contactOf(credentials);
    const user = this.store.findByContact(contact.email, contact.phone);
    // An unknown contact and a wrong password are indistinguishable on purpose.
    if (user?.password !== credentials.password) {
      return Promise.resolve(err(IdentityErrors.InvalidCredentials()));
    }
    if (this.requireConfirmation && contact.email !== null && user.emailVerifiedAt === null) {
      return Promise.resolve(err(IdentityErrors.EmailNotConfirmed()));
    }
    return Promise.resolve(ok(this.store.openSession(user)));
  }

  sendMagicLink(input: MagicLinkInput): AsyncResult<void> {
    this.sentMagicLinks.push(input);
    this.store.rememberOtp(input.email);
    return Promise.resolve(ok());
  }

  sendPhoneOtp(input: PhoneOtpInput): AsyncResult<void> {
    this.sentOtps.push(input);
    this.store.rememberOtp(input.phone);
    return Promise.resolve(ok());
  }

  verifyOtp(input: VerifyOtpInput): AsyncResult<AuthSession> {
    const isPhone = input.type === 'sms';
    const contact = isPhone ? input.phone : input.email;
    if (!this.store.hasPendingOtp(contact) || input.token !== this.fixedOtp) {
      return Promise.resolve(err(IdentityErrors.OtpInvalid()));
    }
    if (this.store.takeOtp(contact, this.otpTtlMs) === 'expired') {
      return Promise.resolve(err(IdentityErrors.OtpExpired()));
    }
    const now = this.options.clock.now();
    const user =
      this.store.findByContact(isPhone ? null : contact, isPhone ? contact : null) ??
      this.store.createUser({ email: isPhone ? null : contact, phone: isPhone ? contact : null });
    if (isPhone) user.phoneVerifiedAt = now;
    else user.emailVerifiedAt = now;
    this.notify(user);
    return Promise.resolve(ok(this.store.openSession(user)));
  }

  signInWithGoogle(input: { redirectTo: string }): AsyncResult<OAuthStart> {
    const state = this.options.ids.next();
    const url = `https://accounts.google.com/o/oauth2/v2/auth?state=${state}&redirect_uri=${encodeURIComponent(input.redirectTo)}`;
    return Promise.resolve(ok({ url }));
  }

  signOut(scope: SignOutScope = 'local'): AsyncResult<void> {
    this.store.closeSessions(scope);
    return Promise.resolve(ok());
  }

  getSession(): AsyncResult<AuthSession | null> {
    const current = this.store.current;
    if (current === null) return Promise.resolve(ok(null));
    if (current.expiresAt.getTime() <= this.options.clock.now().getTime()) {
      return Promise.resolve(this.store.rotate(current));
    }
    return Promise.resolve(this.store.toAuthSession(current));
  }

  refreshSession(refreshToken?: string): AsyncResult<AuthSession> {
    const session =
      refreshToken === undefined
        ? this.store.current
        : this.store.findSessionByRefreshToken(refreshToken);
    if (session === null) return Promise.resolve(err(IdentityErrors.SessionMissing()));
    return Promise.resolve(this.store.rotate(session));
  }

  enrollTotp(friendlyName?: string): AsyncResult<TotpEnrollment> {
    const current = this.store.currentUser();
    if (!current.ok) return Promise.resolve(current);
    const user = current.value.user;
    const id = this.options.ids.next();
    const secret = `MOCKSECRET${id.slice(-6).toUpperCase()}`;
    user.factors.push({
      id,
      friendlyName: friendlyName ?? null,
      status: 'unverified',
      secret,
      createdAt: this.options.clock.now(),
    });
    const label = encodeURIComponent(user.email ?? user.phone ?? user.id);
    const uri = `otpauth://totp/Pravah:${label}?secret=${secret}&issuer=Pravah`;
    return Promise.resolve(
      ok({ factorId: id, qrCodeSvg: `<svg><text>${uri}</text></svg>`, secret, uri }),
    );
  }

  verifyTotp(input: { factorId: string; code: string }): AsyncResult<AuthSession> {
    const current = this.store.currentUser();
    if (!current.ok) return Promise.resolve(current);
    const factor = current.value.user.factors.find((f) => f.id === input.factorId);
    if (factor === undefined) return Promise.resolve(err(IdentityErrors.MfaFactorNotFound()));
    if (input.code !== this.fixedOtp) return Promise.resolve(err(IdentityErrors.MfaCodeInvalid()));
    factor.status = 'verified';
    this.notify(current.value.user);
    return Promise.resolve(this.store.rotate(current.value.session));
  }

  listFactors(): AsyncResult<readonly MfaFactor[]> {
    const current = this.store.currentUser();
    if (!current.ok) return Promise.resolve(current);
    return Promise.resolve(
      ok(
        current.value.user.factors.map((f) => ({
          id: f.id,
          type: 'totp' as const,
          friendlyName: f.friendlyName,
          status: f.status,
          createdAt: f.createdAt,
        })),
      ),
    );
  }

  unenrollFactor(factorId: string): AsyncResult<void> {
    const current = this.store.currentUser();
    if (!current.ok) return Promise.resolve(current);
    const user = current.value.user;
    const before = user.factors.length;
    user.factors = user.factors.filter((f) => f.id !== factorId);
    if (user.factors.length === before) {
      return Promise.resolve(err(IdentityErrors.MfaFactorNotFound({ factorId })));
    }
    this.notify(user);
    return Promise.resolve(ok());
  }

  private notify(user: MockUser): AuthUser {
    const snapshot = this.store.toAuthUser(user);
    this.options.onUserChanged?.(snapshot);
    return snapshot;
  }
}

function contactOf(credentials: PasswordCredentials): {
  email: string | null;
  phone: string | null;
} {
  return 'email' in credentials
    ? { email: credentials.email, phone: null }
    : { email: null, phone: credentials.phone };
}
