import { createInMemoryIdentityAccess, type InMemoryIdentityAccess } from '@pravah/identity-access';
import { FixedClock, MemoryLogger, asId, createActorContext } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { type PendingVerification } from '../lib/pending-verification';
import { signedInContext } from './complete-sign-in';
import {
  resendCodeFlow,
  sendMagicLinkFlow,
  sendPhoneOtpFlow,
  signInWithPasswordFlow,
  signUpWithPasswordFlow,
  startGoogleSignInFlow,
  verifyCodeFlow,
  type AuthFlowDeps,
} from './flows';

const APP_URL = 'http://localhost:3000';
const DEVICE = {
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Chrome/130.0',
  ipAddress: '203.0.113.7',
  deviceLabel: 'Chrome on macOS',
};

let clock: FixedClock;
let identity: InMemoryIdentityAccess;
let deps: AuthFlowDeps;

beforeEach(() => {
  clock = new FixedClock('2026-10-26T10:00:00.000Z');
  identity = createInMemoryIdentityAccess({ clock });
  deps = {
    identity: identity.module,
    ctx: createActorContext({ clock, logger: new MemoryLogger(), correlationId: 'test-request' }),
    device: DEVICE,
    locale: 'hi-IN',
    appUrl: APP_URL,
  };
});

function callbackOf(url: string): URL {
  return new URL(url);
}

describe('signInWithPasswordFlow', () => {
  it('signs in, records the device and continues to next', async () => {
    const user = identity.auth.seedUser({
      email: 'asha@example.com',
      password: 'chai-and-biscuits',
    });
    const result = await signInWithPasswordFlow(deps, {
      email: 'asha@example.com',
      password: 'chai-and-biscuits',
      next: '/app/chai-point',
    });
    expect(result).toEqual({ ok: true, value: { redirectTo: '/app/chai-point' } });
    const sessions = await identity.sessions.listForUser(user.id, { includeRevoked: false });
    expect(sessions.ok && sessions.value.map((s) => s.props.deviceLabel)).toEqual([
      'Chrome on macOS',
    ]);
  });

  it('refuses a wrong password with the identity error code', async () => {
    identity.auth.seedUser({ email: 'asha@example.com', password: 'chai-and-biscuits' });
    const result = await signInWithPasswordFlow(deps, {
      email: 'asha@example.com',
      password: 'coffee-and-cake',
      next: null,
    });
    expect(result.ok ? null : result.error.code).toBe('IDENTITY_INVALID_CREDENTIALS');
  });

  it('sends accounts with a verified authenticator to the two-factor challenge', async () => {
    identity.auth.seedUser({ email: 'asha@example.com', password: 'chai-and-biscuits' });
    const first = await signInWithPasswordFlow(deps, {
      email: 'asha@example.com',
      password: 'chai-and-biscuits',
      next: null,
    });
    expect(first.ok).toBe(true);
    const session = await identity.auth.getSession();
    const userId = session.ok && session.value ? session.value.user.id : null;
    const ctx = signedInContext(deps.ctx, String(userId));
    const enrollment = await identity.module.auth.enrollTotp.execute({}, ctx);
    if (!enrollment.ok) throw new Error(enrollment.error.code);
    await identity.module.auth.verifyTotp.execute(
      { factorId: enrollment.value.factorId, code: '123456' },
      ctx,
    );

    const second = await signInWithPasswordFlow(deps, {
      email: 'asha@example.com',
      password: 'chai-and-biscuits',
      next: '/app/chai-point',
    });
    expect(second).toEqual({
      ok: true,
      value: { redirectTo: '/two-factor?next=%2Fapp%2Fchai-point' },
    });
  });
});

describe('codes and links', () => {
  it('texts a code and remembers who is waiting, without an unsafe next', async () => {
    const result = await sendPhoneOtpFlow(deps, {
      phone: '+919876543210',
      next: 'https://evil.example',
      purpose: 'sign-in',
    });
    expect(result).toEqual({
      ok: true,
      value: {
        channel: 'sms',
        target: '+919876543210',
        purpose: 'sign-in',
        confirmation: false,
        sentAt: clock.now().getTime(),
        next: null,
        displayName: null,
        marketingConsent: false,
      },
    });
    expect(identity.auth.sentOtps).toEqual([{ phone: '+919876543210' }]);
  });

  it('e-mails a link that comes back through the callback, to onboarding for sign-ups', async () => {
    const result = await sendMagicLinkFlow(deps, {
      email: 'asha@example.com',
      next: null,
      purpose: 'sign-up',
      marketingConsent: true,
    });
    expect(result.ok).toBe(true);
    const [sent] = identity.auth.sentMagicLinks;
    const callback = callbackOf(String(sent?.redirectTo));
    expect(callback.pathname).toBe('/auth/callback');
    expect(callback.searchParams.get('next')).toBe('/onboarding');
    expect(callback.searchParams.get('method')).toBe('magic_link');
  });

  it('verifies the code, completes the new profile with the sign-up details and consent', async () => {
    const sent = await sendPhoneOtpFlow(deps, {
      phone: '+919876543210',
      next: null,
      purpose: 'sign-up',
      displayName: 'आशा वर्मा',
      marketingConsent: true,
    });
    if (!sent.ok) throw new Error(sent.error.code);
    const result = await verifyCodeFlow(deps, sent.value, '123456');
    expect(result).toEqual({ ok: true, value: { redirectTo: '/onboarding' } });

    const session = await identity.auth.getSession();
    if (!session.ok || !session.value) throw new Error('expected a session');
    const profile = await identity.profiles.findById(session.value.user.id);
    if (!profile.ok || !profile.value) throw new Error('expected a profile');
    expect(profile.value.props.displayName).toBe('आशा वर्मा');
    expect(profile.value.props.marketingConsent).toBe(true);
    expect(profile.value.props.preferences.locale).toBe('hi-IN');
    expect(profile.value.props.registeredAt).not.toBeNull();
  });

  it('rejects a wrong code', async () => {
    const sent = await sendPhoneOtpFlow(deps, {
      phone: '+919876543210',
      next: null,
      purpose: 'sign-in',
    });
    if (!sent.ok) throw new Error(sent.error.code);
    const result = await verifyCodeFlow(deps, sent.value, '654321');
    expect(result.ok ? null : result.error.code).toBe('IDENTITY_OTP_INVALID');
  });

  it('holds resends back for the cooldown, then sends again with a new time', async () => {
    const sent = await sendPhoneOtpFlow(deps, {
      phone: '+919876543210',
      next: null,
      purpose: 'sign-in',
    });
    if (!sent.ok) throw new Error(sent.error.code);
    clock.advance(10_000);
    const early = await resendCodeFlow(deps, sent.value);
    expect(early.ok ? null : early.error.code).toBe('IDENTITY_RATE_LIMITED');
    expect(early.ok ? null : early.error.details).toEqual({ retryAfterSeconds: 20 });

    clock.advance(20_000);
    const resent = await resendCodeFlow(deps, sent.value);
    expect(resent.ok && resent.value.sentAt).toBe(clock.now().getTime());
    expect(identity.auth.sentOtps).toHaveLength(2);
  });

  it('resends e-mail codes as a fresh link', async () => {
    const pending: PendingVerification = {
      channel: 'email',
      target: 'asha@example.com',
      purpose: 'sign-in',
      confirmation: false,
      sentAt: clock.now().getTime() - 60_000,
      next: '/account',
      displayName: null,
      marketingConsent: false,
    };
    const resent = await resendCodeFlow(deps, pending);
    expect(resent.ok).toBe(true);
    expect(
      callbackOf(String(identity.auth.sentMagicLinks[0]?.redirectTo)).searchParams.get('next'),
    ).toBe('/account');
  });
});

describe('signUpWithPasswordFlow', () => {
  const input = {
    displayName: 'Asha Verma',
    email: 'asha@example.com',
    password: 'chai-and-biscuits',
    marketingConsent: false,
    next: null,
  };

  it('signs the new account in and continues to onboarding', async () => {
    const result = await signUpWithPasswordFlow(deps, input);
    expect(result).toEqual({ ok: true, value: { kind: 'signed-in', redirectTo: '/onboarding' } });
    const session = await identity.auth.getSession();
    if (!session.ok || !session.value) throw new Error('expected a session');
    const profile = await identity.profiles.findById(asId(session.value.user.id));
    expect(profile.ok && profile.value?.props.displayName).toBe('Asha Verma');
    expect(profile.ok && profile.value?.props.marketingConsent).toBe(false);
  });

  it('waits for the e-mail confirmation when the provider asks for one', async () => {
    identity = createInMemoryIdentityAccess({ clock, requireConfirmation: true });
    const result = await signUpWithPasswordFlow({ ...deps, identity: identity.module }, input);
    expect(result.ok && result.value.kind).toBe('confirm-email');
    expect(
      result.ok && result.value.kind === 'confirm-email' && result.value.pending,
    ).toMatchObject({
      channel: 'email',
      target: 'asha@example.com',
      purpose: 'sign-up',
      confirmation: true,
    });
  });

  it('reports an existing account', async () => {
    identity.auth.seedUser({ email: 'asha@example.com', password: 'something-else' });
    const result = await signUpWithPasswordFlow(deps, input);
    expect(result.ok ? null : result.error.code).toBe('IDENTITY_USER_ALREADY_EXISTS');
  });
});

describe('startGoogleSignInFlow', () => {
  it('returns the consent URL, which comes back through the callback', async () => {
    const result = await startGoogleSignInFlow(deps, { next: '/app/acme', purpose: 'sign-in' });
    if (!result.ok) throw new Error(result.error.code);
    const consent = new URL(result.value.redirectTo);
    expect(consent.hostname).toBe('accounts.google.com');
    const callback = new URL(String(consent.searchParams.get('redirect_uri')));
    expect(callback.pathname).toBe('/auth/callback');
    expect(callback.searchParams.get('next')).toBe('/app/acme');
    expect(callback.searchParams.get('method')).toBe('google');
  });
});
