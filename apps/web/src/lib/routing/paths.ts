/**
 * Route constants shared by the proxy, layouts and links. Kept in one place so a renamed route
 * cannot leave a stale redirect behind.
 */
export const ROUTES = {
  home: '/',
  signIn: '/sign-in',
  signUp: '/sign-up',
  twoFactor: '/two-factor',
  onboarding: '/onboarding',
  authCallback: '/auth/callback',
  account: '/account',
  dashboardPicker: '/app',
  accountant: '/accountant',
  admin: '/admin',
  design: '/design',
} as const;

/** Areas that need a signed-in user; the proxy redirects anonymous visitors to sign-in. */
export const PROTECTED_PREFIXES = [
  '/account',
  '/app',
  '/accountant',
  '/admin',
  '/onboarding',
] as const;

/**
 * Screens for signed-out visitors only; a signed-in user is sent on. Not listed on purpose:
 * `/reset-password` (arrives with a recovery session), `/two-factor` (signed in, needs a second
 * factor), `/invite/*` and `/auth/callback`.
 */
export const GUEST_ONLY_PATHS = ['/sign-in', '/sign-up', '/forgot-password', '/verify'] as const;

/** Where a freshly signed-in user lands when no `next` was requested. */
export const DEFAULT_SIGNED_IN_PATH = ROUTES.account;

export function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix));
}

export function isGuestOnlyPath(pathname: string): boolean {
  return GUEST_ONLY_PATHS.some((path) => matchesPrefix(pathname, path));
}
