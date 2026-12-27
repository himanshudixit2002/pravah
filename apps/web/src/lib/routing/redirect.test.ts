import { describe, expect, it } from 'vitest';
import { isGuestOnlyPath, isProtectedPath } from './paths';
import { isTwoFactorPath, safeRedirectPath, signInPathFor, twoFactorPathFor } from './redirect';

describe('safeRedirectPath', () => {
  it('keeps same-origin paths with query and hash', () => {
    expect(safeRedirectPath('/app/acme?tab=team#roles')).toBe('/app/acme?tab=team#roles');
  });

  it.each([
    '//evil.com',
    'https://evil.com',
    '/\\evil.com',
    'javascript:alert(1)',
    '',
    'app',
    '/a\u0000b',
  ])('rejects %j', (candidate) => {
    expect(safeRedirectPath(candidate)).toBeNull();
  });
});

describe('signInPathFor', () => {
  it('encodes the return path', () => {
    expect(signInPathFor('/app/acme/products?page=2')).toBe(
      '/sign-in?next=%2Fapp%2Facme%2Fproducts%3Fpage%3D2',
    );
  });

  it('never loops back to sign-in or leaks an unsafe target', () => {
    expect(signInPathFor('/sign-in')).toBe('/sign-in');
    expect(signInPathFor('//evil.com')).toBe('/sign-in');
  });
});

describe('twoFactorPathFor', () => {
  it('carries the destination through the challenge, never itself or an unsafe target', () => {
    expect(twoFactorPathFor('/app/acme')).toBe('/two-factor?next=%2Fapp%2Facme');
    expect(twoFactorPathFor('/two-factor')).toBe('/two-factor');
    expect(twoFactorPathFor('https://evil.com')).toBe('/two-factor');
  });

  it('recognises the challenge itself, so it is never sent to itself', () => {
    expect(isTwoFactorPath('/two-factor')).toBe(true);
    expect(isTwoFactorPath('/two-factor?next=%2Fapp')).toBe(true);
    expect(isTwoFactorPath('/two-factor-help')).toBe(false);
    expect(isTwoFactorPath('/app/acme')).toBe(false);
  });
});

describe('route guards', () => {
  it('protects the signed-in areas and only them', () => {
    expect(isProtectedPath('/account')).toBe(true);
    expect(isProtectedPath('/app/acme/sales')).toBe(true);
    expect(isProtectedPath('/admin/plans')).toBe(true);
    expect(isProtectedPath('/apps')).toBe(false);
    expect(isProtectedPath('/')).toBe(false);
  });

  it('treats sign-in and sign-up as guest-only but not password reset', () => {
    expect(isGuestOnlyPath('/sign-in')).toBe(true);
    expect(isGuestOnlyPath('/sign-up')).toBe(true);
    expect(isGuestOnlyPath('/reset-password')).toBe(false);
  });
});
