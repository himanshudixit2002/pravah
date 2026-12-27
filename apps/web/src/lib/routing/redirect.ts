import { ROUTES } from './paths';

/** Query parameter that carries the page to return to after signing in. */
export const NEXT_PARAM = 'next';

/**
 * Query parameter of `/auth/callback` naming the sign-in method that sent the user there
 * (`magic_link`, `google`...): the callback completes registration for it (`RegisterUser`).
 */
export const CALLBACK_METHOD_PARAM = 'method';

const ORIGIN_PLACEHOLDER = 'https://pravah.invalid';

/**
 * Accepts only same-origin, absolute paths ("/app/acme?tab=1"). Anything that could leave the site
 * ("//evil.com", "https://evil.com", "/\\evil.com", "javascript:") becomes `null`, so a crafted
 * sign-in link can never redirect a user elsewhere (open redirect).
 */
export function safeRedirectPath(candidate: string | null | undefined): string | null {
  if (!candidate || !candidate.startsWith('/') || candidate.startsWith('//')) return null;
  if (candidate.includes('\\') || /[\u0000-\u001f]/.test(candidate)) return null;
  try {
    const url = new URL(candidate, ORIGIN_PLACEHOLDER);
    if (url.origin !== ORIGIN_PLACEHOLDER) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

/** `/sign-in?next=%2Fapp%2Facme` for an anonymous visitor of a protected page. */
export function signInPathFor(returnTo: string): string {
  const safe = safeRedirectPath(returnTo);
  if (!safe || safe === ROUTES.signIn) return ROUTES.signIn;
  return `${ROUTES.signIn}?${new URLSearchParams({ [NEXT_PARAM]: safe }).toString()}`;
}

/** The two-factor challenge itself (with or without `?next=`). */
export function isTwoFactorPath(path: string): boolean {
  const safe = safeRedirectPath(path);
  return safe !== null && new URL(safe, ORIGIN_PLACEHOLDER).pathname === ROUTES.twoFactor;
}

/** `/two-factor?next=…`: a session that still has to answer its second factor. */
export function twoFactorPathFor(returnTo: string): string {
  const safe = safeRedirectPath(returnTo);
  if (!safe || safe === ROUTES.twoFactor) return ROUTES.twoFactor;
  return `${ROUTES.twoFactor}?${new URLSearchParams({ [NEXT_PARAM]: safe }).toString()}`;
}
