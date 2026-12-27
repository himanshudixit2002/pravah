import { describe, expect, it } from 'vitest';
import { FALLBACK_AUTH_PROVIDERS, toAuthProviders } from './auth-providers';
import { CALLBACK_METHOD_PARAM } from '@/lib/routing/redirect';
import { buildCallbackUrl } from './callback-url';
import { RESEND_COOLDOWN_SECONDS, cooldownRemaining } from './cooldown';
import { afterSignIn, nextFromSearchParam, safeNext, withNext } from './destinations';
import { isAuthMethod } from './methods';
import { qrCodeDataUrl } from './qr-code';

describe('safeNext', () => {
  it('keeps same-origin paths with their query and hash', () => {
    expect(safeNext('/app/chai-point/products?tab=new#top')).toBe(
      '/app/chai-point/products?tab=new#top',
    );
  });

  it.each(['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)'])(
    'drops %s, which could leave the site',
    (candidate) => {
      expect(safeNext(candidate)).toBeNull();
    },
  );

  it('drops guest-only screens, which would bounce a signed-in user back out', () => {
    expect(safeNext('/sign-in')).toBeNull();
    expect(safeNext('/sign-up?next=/app')).toBeNull();
    expect(safeNext('/verify')).toBeNull();
  });

  it('keeps flows that need a session or arrive with one', () => {
    expect(safeNext('/reset-password')).toBe('/reset-password');
    expect(safeNext('/invite/abc')).toBe('/invite/abc');
  });

  it('reads the first value of an array search parameter', () => {
    expect(nextFromSearchParam(['/account', '/app'])).toBe('/account');
    expect(nextFromSearchParam(undefined)).toBeNull();
  });
});

describe('withNext and afterSignIn', () => {
  it('appends an encoded next only when it is safe', () => {
    expect(withNext('/sign-up', '/app/acme')).toBe('/sign-up?next=%2Fapp%2Facme');
    expect(withNext('/sign-up', 'https://evil.example')).toBe('/sign-up');
    expect(withNext('/sign-up', null)).toBe('/sign-up');
  });

  it('continues to next, else the fallback, else the account area', () => {
    expect(afterSignIn({ next: '/app/acme', mfaRequired: false })).toBe('/app/acme');
    expect(afterSignIn({ next: null, mfaRequired: false, fallback: '/onboarding' })).toBe(
      '/onboarding',
    );
    expect(afterSignIn({ next: null, mfaRequired: false })).toBe('/account');
  });

  it('puts the two-factor challenge first and carries the destination through it', () => {
    expect(afterSignIn({ next: '/app/acme', mfaRequired: true })).toBe(
      '/two-factor?next=%2Fapp%2Facme',
    );
  });
});

describe('buildCallbackUrl', () => {
  it('points at the shell callback with next and the method', () => {
    const url = new URL(
      buildCallbackUrl('http://localhost:3000', { next: '/onboarding', method: 'magic_link' }),
    );
    expect(url.origin + url.pathname).toBe('http://localhost:3000/auth/callback');
    expect(url.searchParams.get('next')).toBe('/onboarding');
    expect(url.searchParams.get(CALLBACK_METHOD_PARAM)).toBe('magic_link');
  });

  it('leaves out an unsafe next', () => {
    const url = new URL(buildCallbackUrl('https://pravah.in', { next: '//evil.example' }));
    expect(url.searchParams.has('next')).toBe(false);
    expect(url.searchParams.has(CALLBACK_METHOD_PARAM)).toBe(false);
  });
});

describe('cooldownRemaining', () => {
  const sentAt = Date.parse('2026-10-26T10:00:00Z');

  it('counts down whole seconds from the last send', () => {
    expect(cooldownRemaining(sentAt, sentAt)).toBe(RESEND_COOLDOWN_SECONDS);
    expect(cooldownRemaining(sentAt, sentAt + 12_400)).toBe(18);
    expect(cooldownRemaining(sentAt, sentAt + 29_999)).toBe(1);
    expect(cooldownRemaining(sentAt, sentAt + 30_000)).toBe(0);
    expect(cooldownRemaining(sentAt, sentAt + 90_000)).toBe(0);
  });

  it('treats a send time in the future (clock skew) as just sent', () => {
    expect(cooldownRemaining(sentAt + 5_000, sentAt)).toBe(RESEND_COOLDOWN_SECONDS);
  });
});

describe('toAuthProviders', () => {
  it('reads the provider switches of the auth settings endpoint', () => {
    expect(
      toAuthProviders({
        external: { email: true, phone: true, google: false },
        disable_signup: false,
        sms_provider: 'twilio',
      }),
    ).toEqual({ email: true, phone: true, google: false, signUp: true });
  });

  it('reports paused sign-ups', () => {
    expect(toAuthProviders({ external: { email: true }, disable_signup: true }).signUp).toBe(false);
  });

  it('falls back to e-mail only for an unexpected answer', () => {
    expect(toAuthProviders({ message: 'no api key' })).toEqual(FALLBACK_AUTH_PROVIDERS);
  });
});

describe('qrCodeDataUrl', () => {
  it('re-encodes the SVG markup behind the unencoded data header', () => {
    const svg = '<svg fill="#000"><path d="M0 0"/></svg>';
    const url = qrCodeDataUrl(`data:image/svg+xml;utf-8,${svg}`);
    expect(url).toBe(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    expect(url).not.toContain('#');
  });

  it('accepts bare markup too', () => {
    expect(qrCodeDataUrl('<svg/>')).toBe('data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E');
  });
});

describe('isAuthMethod', () => {
  it('accepts the three tab keys only', () => {
    expect(['password', 'emailLink', 'phone'].every(isAuthMethod)).toBe(true);
    expect(isAuthMethod('google')).toBe(false);
    expect(isAuthMethod(undefined)).toBe(false);
  });
});
