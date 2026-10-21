import { CommonErrors, type UserId } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { IdentityErrors } from '../domain/errors';
import { createInMemoryIdentityAccess } from '../infrastructure/create-in-memory';
import { MOCK_FIXED_OTP } from '../infrastructure/in-memory/mock-auth-gateway';
import {
  TEST_PASSWORD,
  createIdentityTestWorld,
  type IdentityTestWorld,
} from '../infrastructure/testing';

describe('auth use cases', () => {
  let world: IdentityTestWorld;

  beforeEach(() => {
    world = createIdentityTestWorld();
  });

  const anon = () => world.ctxFor(null);

  it('signs up with a password and reports whether confirmation is needed', async () => {
    const result = await world.ia.module.auth.signUpWithPassword.execute(
      { credentials: { email: 'ravi@example.com', password: TEST_PASSWORD }, displayName: 'Ravi' },
      anon(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.confirmationRequired).toBe(false);
    expect(result.value.user.email).toBe('ravi@example.com');
    expect(result.value.session?.user.id).toBe(result.value.user.id);
    const profile = await world.ia.profiles.findById(result.value.user.id as UserId);
    expect(profile.ok && profile.value?.props.email).toBe('ravi@example.com');

    const weak = await world.ia.module.auth.signUpWithPassword.execute(
      { credentials: { email: 'x@example.com', password: 'short' } },
      anon(),
    );
    expect(weak.ok).toBe(false);
    if (!weak.ok) expect(weak.error.code).toBe(CommonErrors.ValidationFailed.code);
  });

  it('requires confirmation when the provider demands it', async () => {
    const gated = createInMemoryIdentityAccess({
      clock: world.harness.clock,
      ids: world.ids,
      publisher: world.harness.bus,
      requireConfirmation: true,
    });
    const result = await gated.module.auth.signUpWithPassword.execute(
      { credentials: { email: 'new@example.com', password: TEST_PASSWORD } },
      anon(),
    );
    expect(result.ok && result.value.confirmationRequired).toBe(true);
    expect(result.ok && result.value.session).toBeNull();
    expect(result.ok && result.value.user.emailVerifiedAt).toBeNull();
    const signIn = await gated.module.auth.signInWithPassword.execute(
      { credentials: { email: 'new@example.com', password: TEST_PASSWORD } },
      anon(),
    );
    expect(signIn.ok).toBe(false);
    if (!signIn.ok) expect(signIn.error.code).toBe(IdentityErrors.EmailNotConfirmed.code);
    // Verifying the emailed code confirms the address and opens the first session.
    await gated.module.auth.sendMagicLink.execute({ email: 'new@example.com' }, anon());
    const confirmed = await gated.module.auth.verifyOtp.execute(
      { type: 'email', email: 'new@example.com', token: MOCK_FIXED_OTP },
      anon(),
    );
    expect(confirmed.ok && confirmed.value.user.emailVerifiedAt).not.toBeNull();
    const seeded = gated.auth.seedUser({ email: 'seed@example.com', password: TEST_PASSWORD });
    expect(seeded.emailVerifiedAt).not.toBeNull();
  });

  it('signs in with a password and refuses wrong credentials', async () => {
    await world.signUp('ravi@example.com');
    await world.ia.auth.signOut('global');
    const wrong = await world.ia.module.auth.signInWithPassword.execute(
      { credentials: { email: 'ravi@example.com', password: 'wrong-password' } },
      anon(),
    );
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.error.code).toBe(IdentityErrors.InvalidCredentials.code);
    const right = await world.ia.module.auth.signInWithPassword.execute(
      { credentials: { email: 'ravi@example.com', password: TEST_PASSWORD } },
      anon(),
    );
    expect(right.ok && right.value.user.email).toBe('ravi@example.com');
    const current = await world.ia.module.auth.getCurrentSession.execute({}, anon());
    expect(current.ok && current.value?.sessionId).toBe(right.ok ? right.value.sessionId : null);
  });

  it('runs the phone OTP flow end to end', async () => {
    const sent = await world.ia.module.auth.sendPhoneOtp.execute(
      { phone: '+919876543210', channel: 'sms' },
      anon(),
    );
    expect(sent.ok).toBe(true);
    expect(world.ia.auth.sentOtps).toHaveLength(1);
    const wrong = await world.ia.module.auth.verifyOtp.execute(
      { type: 'sms', phone: '+919876543210', token: '000000' },
      anon(),
    );
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.error.code).toBe(IdentityErrors.OtpInvalid.code);
    const right = await world.ia.module.auth.verifyOtp.execute(
      { type: 'sms', phone: '+919876543210', token: MOCK_FIXED_OTP },
      anon(),
    );
    expect(right.ok && right.value.user.phone).toBe('+919876543210');
    expect(right.ok && right.value.user.phoneVerifiedAt).not.toBeNull();
    const invalid = await world.ia.module.auth.sendPhoneOtp.execute({ phone: '98765' }, anon());
    expect(invalid.ok).toBe(false);
  });

  it('expires an OTP after its lifetime', async () => {
    await world.ia.module.auth.sendPhoneOtp.execute({ phone: '+919876543210' }, anon());
    world.harness.clock.advance(11 * 60_000);
    const late = await world.ia.module.auth.verifyOtp.execute(
      { type: 'sms', phone: '+919876543210', token: MOCK_FIXED_OTP },
      anon(),
    );
    expect(late.ok).toBe(false);
    if (!late.ok) expect(late.error.code).toBe(IdentityErrors.OtpExpired.code);
  });

  it('sends a magic link and verifies it', async () => {
    const sent = await world.ia.module.auth.sendMagicLink.execute(
      { email: 'ravi@example.com', redirectTo: 'https://app.test/auth/callback' },
      anon(),
    );
    expect(sent.ok).toBe(true);
    expect(world.ia.auth.sentMagicLinks[0]?.redirectTo).toBe('https://app.test/auth/callback');
    const session = await world.ia.module.auth.verifyOtp.execute(
      { type: 'magiclink', email: 'ravi@example.com', token: MOCK_FIXED_OTP },
      anon(),
    );
    expect(session.ok && session.value.user.emailVerifiedAt).not.toBeNull();
  });

  it('starts Google sign-in and completes it through the mock callback', async () => {
    const start = await world.ia.module.auth.startGoogleSignIn.execute(
      { redirectTo: 'https://app.test/auth/callback' },
      anon(),
    );
    expect(start.ok && start.value.url).toContain(
      encodeURIComponent('https://app.test/auth/callback'),
    );
    const session = world.ia.auth.completeGoogleSignIn('g@example.com');
    expect(session.user.email).toBe('g@example.com');
    expect(session.user.emailVerifiedAt).not.toBeNull();
    const bad = await world.ia.module.auth.startGoogleSignIn.execute(
      { redirectTo: 'nope' },
      anon(),
    );
    expect(bad.ok).toBe(false);
  });

  it('refreshes a session, rotating tokens', async () => {
    const session = await world.signUp('ravi@example.com');
    const refreshed = await world.ia.module.auth.refreshSession.execute(
      { refreshToken: session.refreshToken },
      anon(),
    );
    expect(refreshed.ok && refreshed.value.refreshToken).not.toBe(session.refreshToken);
    expect(refreshed.ok && refreshed.value.user.id).toBe(session.user.id);
    const stale = await world.ia.module.auth.refreshSession.execute(
      { refreshToken: 'refresh-unknown' },
      anon(),
    );
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error.code).toBe(IdentityErrors.SessionMissing.code);
    world.harness.clock.advance(2 * 60 * 60_000);
    const auto = await world.ia.module.auth.getCurrentSession.execute({}, anon());
    expect(auto.ok && auto.value?.user.id).toBe(session.user.id);
  });

  it('enrols, verifies, lists and removes a TOTP factor', async () => {
    const session = await world.signUp('ravi@example.com');
    const ctx = world.ctxFor(session.user.id);
    const enrolled = await world.ia.module.auth.enrollTotp.execute({ friendlyName: 'Phone' }, ctx);
    expect(enrolled.ok).toBe(true);
    if (!enrolled.ok) return;
    expect(enrolled.value.uri).toContain('otpauth://totp/');
    const wrong = await world.ia.module.auth.verifyTotp.execute(
      { factorId: enrolled.value.factorId, code: '000000' },
      ctx,
    );
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.error.code).toBe(IdentityErrors.MfaCodeInvalid.code);
    const verified = await world.ia.module.auth.verifyTotp.execute(
      { factorId: enrolled.value.factorId, code: MOCK_FIXED_OTP },
      ctx,
    );
    expect(verified.ok && verified.value.user.mfaEnrolled).toBe(true);
    const factors = await world.ia.module.auth.listMfaFactors.execute({}, ctx);
    expect(factors.ok && factors.value).toEqual([
      {
        id: enrolled.value.factorId,
        type: 'totp',
        friendlyName: 'Phone',
        status: 'verified',
        createdAt: '2026-04-01T09:00:00.000Z',
      },
    ]);
    const unknown = await world.ia.module.auth.unenrollMfaFactor.execute({ factorId: 'nope' }, ctx);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error.code).toBe(IdentityErrors.MfaFactorNotFound.code);
    const removed = await world.ia.module.auth.unenrollMfaFactor.execute(
      { factorId: enrolled.value.factorId },
      ctx,
    );
    expect(removed.ok).toBe(true);
    const after = await world.ia.module.auth.listMfaFactors.execute({}, ctx);
    expect(after.ok && after.value).toEqual([]);
  });

  it('requires an actor for MFA operations', async () => {
    for (const result of await Promise.all([
      world.ia.module.auth.enrollTotp.execute({}, anon()),
      world.ia.module.auth.verifyTotp.execute({ factorId: 'f', code: '123456' }, anon()),
      world.ia.module.auth.listMfaFactors.execute({}, anon()),
      world.ia.module.auth.unenrollMfaFactor.execute({ factorId: 'f' }, anon()),
    ])) {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe(CommonErrors.Unauthenticated.code);
    }
    const noSession = await world.ia.module.auth.enrollTotp.execute(
      {},
      world.ctxFor(world.ids.next<'UserId'>()),
    );
    expect(noSession.ok).toBe(false);
    if (!noSession.ok) expect(noSession.error.code).toBe(IdentityErrors.SessionMissing.code);
  });

  it('soft-deletes a user at the provider', async () => {
    const session = await world.signUp('ravi@example.com');
    await world.ia.authAdmin.deleteUser(session.user.id);
    expect(await world.ia.auth.getSession()).toEqual({ ok: true, value: null });
    const signIn = await world.ia.auth.signInWithPassword({
      email: 'ravi@example.com',
      password: TEST_PASSWORD,
    });
    expect(signIn.ok).toBe(false);
    expect(world.ia.auth.userById(world.ids.next<'UserId'>())).toBeNull();
  });
});
