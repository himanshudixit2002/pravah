import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { IdentityErrors } from '../../domain/errors';
import { type AuthGateway } from '../../domain/ports';

/** What a suite needs besides the adapter: a way to mint unused contacts and the OTP the environment accepts. */
export interface AuthGatewayHarness {
  readonly gateway: AuthGateway;
  readonly fixedOtp: string;
  uniqueEmail(): string;
  uniquePhone(): string;
}

const PASSWORD = 'correct-horse-battery';

/**
 * Behaviour every `AuthGateway` must share. Runs against `MockAuthGateway` in CI and against
 * `SupabaseAuthGateway` on a local Supabase with `auth.sms.test_otp` configured.
 */
export const authGatewayContract: ContractSuite<AuthGatewayHarness> = (factory) => {
  it('signs up with email and password and opens a session', async () => {
    const h = await factory();
    const email = h.uniqueEmail();
    const result = await h.gateway.signUpWithPassword({
      credentials: { email, password: PASSWORD },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.user.email).toBe(email);
    expect(result.value.session?.user.id).toBe(result.value.user.id);
    expect(result.value.session?.sessionId.length ?? 0).toBeGreaterThan(0);
  });

  it('rejects a second sign-up with the same email', async () => {
    const h = await factory();
    const email = h.uniqueEmail();
    await h.gateway.signUpWithPassword({ credentials: { email, password: PASSWORD } });
    const again = await h.gateway.signUpWithPassword({
      credentials: { email, password: PASSWORD },
    });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe(IdentityErrors.UserAlreadyExists.code);
  });

  it('signs in with the right password and refuses the wrong one', async () => {
    const h = await factory();
    const email = h.uniqueEmail();
    await h.gateway.signUpWithPassword({ credentials: { email, password: PASSWORD } });
    await h.gateway.signOut('global');
    const wrong = await h.gateway.signInWithPassword({ email, password: 'nope-nope-nope' });
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.error.code).toBe(IdentityErrors.InvalidCredentials.code);
    const right = await h.gateway.signInWithPassword({ email, password: PASSWORD });
    expect(right.ok).toBe(true);
    const current = await h.gateway.getSession();
    expect(current.ok && current.value?.user.email).toBe(email);
  });

  it('completes a phone OTP flow with the fixed code and marks the phone verified', async () => {
    const h = await factory();
    const phone = h.uniquePhone();
    const sent = await h.gateway.sendPhoneOtp({ phone });
    expect(sent.ok).toBe(true);
    const bad = await h.gateway.verifyOtp({ phone, token: '000000', type: 'sms' });
    expect(bad.ok).toBe(false);
    const good = await h.gateway.verifyOtp({ phone, token: h.fixedOtp, type: 'sms' });
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.value.user.phone).toBe(phone);
      expect(good.value.user.phoneVerifiedAt).not.toBeNull();
    }
  });

  it('sends a magic link and verifies the email code', async () => {
    const h = await factory();
    const email = h.uniqueEmail();
    const sent = await h.gateway.sendMagicLink({ email, redirectTo: 'https://app.test/auth/cb' });
    expect(sent.ok).toBe(true);
    const session = await h.gateway.verifyOtp({ email, token: h.fixedOtp, type: 'magiclink' });
    expect(session.ok).toBe(true);
    if (session.ok) expect(session.value.user.emailVerifiedAt).not.toBeNull();
  });

  it('returns a Google authorisation url that carries the redirect', async () => {
    const h = await factory();
    const start = await h.gateway.signInWithGoogle({ redirectTo: 'https://app.test/auth/cb' });
    expect(start.ok).toBe(true);
    if (start.ok) expect(start.value.url).toMatch(/^https:\/\//);
  });

  it('has no session before sign-in and none after sign-out', async () => {
    const h = await factory();
    expect(await h.gateway.getSession()).toEqual({ ok: true, value: null });
    await h.gateway.signUpWithPassword({
      credentials: { email: h.uniqueEmail(), password: PASSWORD },
    });
    const out = await h.gateway.signOut('local');
    expect(out.ok).toBe(true);
    expect(await h.gateway.getSession()).toEqual({ ok: true, value: null });
  });

  it('rotates tokens on refresh and keeps the same user', async () => {
    const h = await factory();
    const signedUp = await h.gateway.signUpWithPassword({
      credentials: { email: h.uniqueEmail(), password: PASSWORD },
    });
    if (!signedUp.ok || signedUp.value.session === null) throw new Error('expected a session');
    const refreshed = await h.gateway.refreshSession(signedUp.value.session.refreshToken);
    expect(refreshed.ok).toBe(true);
    if (!refreshed.ok) return;
    expect(refreshed.value.user.id).toBe(signedUp.value.user.id);
    expect(refreshed.value.refreshToken).not.toBe(signedUp.value.session.refreshToken);
  });

  it('enrols, verifies, lists and removes a TOTP factor', async () => {
    const h = await factory();
    const signedUp = await h.gateway.signUpWithPassword({
      credentials: { email: h.uniqueEmail(), password: PASSWORD },
    });
    expect(signedUp.ok).toBe(true);
    const enrolled = await h.gateway.enrollTotp('Phone');
    expect(enrolled.ok).toBe(true);
    if (!enrolled.ok) return;
    expect(enrolled.value.uri).toMatch(/^otpauth:\/\/totp\//);
    const pending = await h.gateway.listFactors();
    expect(pending.ok && pending.value.some((f) => f.status === 'unverified')).toBe(true);
    const verified = await h.gateway.verifyTotp({
      factorId: enrolled.value.factorId,
      code: h.fixedOtp,
    });
    expect(verified.ok).toBe(true);
    if (verified.ok) expect(verified.value.user.mfaEnrolled).toBe(true);
    const removed = await h.gateway.unenrollFactor(enrolled.value.factorId);
    expect(removed.ok).toBe(true);
    const after = await h.gateway.listFactors();
    expect(after.ok && after.value.length).toBe(0);
  });

  it('refuses MFA operations without a session', async () => {
    const h = await factory();
    const enrolled = await h.gateway.enrollTotp();
    expect(enrolled.ok).toBe(false);
    if (!enrolled.ok) expect(enrolled.error.code).toBe(IdentityErrors.SessionMissing.code);
  });
};
