import { DEFAULT_SIGNED_IN_PATH, ROUTES, isGuestOnlyPath } from '@/lib/routing/paths';
import { NEXT_PARAM, safeRedirectPath, twoFactorPathFor } from '@/lib/routing/redirect';

/** Every screen of the auth surface. `/auth/callback` is the shell's route handler. */
export const AUTH_ROUTES = {
  signIn: ROUTES.signIn,
  signUp: ROUTES.signUp,
  verify: '/verify',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  twoFactor: ROUTES.twoFactor,
  onboarding: ROUTES.onboarding,
} as const;

/** Where a new account continues when no `next` was requested: the business set-up wizard. */
export const AFTER_SIGN_UP_PATH = ROUTES.onboarding;

const ORIGIN = 'https://pravah.invalid';

/**
 * A safe destination: same-origin only (see `safeRedirectPath`) and never a guest-only screen,
 * which would bounce a freshly signed-in user straight back out.
 */
export function safeNext(candidate: string | null | undefined): string | null {
  const safe = safeRedirectPath(candidate);
  if (!safe) return null;
  return isGuestOnlyPath(new URL(safe, ORIGIN).pathname) ? null : safe;
}

/** The `next` search parameter of a page (`searchParams` values may be arrays). */
export function nextFromSearchParam(value: string | readonly string[] | undefined): string | null {
  const raw = typeof value === 'string' ? value : value?.[0];
  return safeNext(raw);
}

/** `path?next=…` when there is a safe destination to carry along, else `path`. */
export function withNext(path: string, next: string | null): string {
  const safe = safeNext(next);
  if (!safe) return path;
  return `${path}?${new URLSearchParams({ [NEXT_PARAM]: safe }).toString()}`;
}

export interface AfterSignInOptions {
  readonly next: string | null;
  /** The account has a verified second factor, so the session is still at assurance level 1. */
  readonly mfaRequired: boolean;
  /** Where to go without a `next`; defaults to the shell's signed-in landing page. */
  readonly fallback?: string;
}

/** Where a completed first factor leads: the two-factor challenge first when one is enrolled. */
export function afterSignIn({ next, mfaRequired, fallback }: AfterSignInOptions): string {
  const destination = safeNext(next) ?? fallback ?? DEFAULT_SIGNED_IN_PATH;
  return mfaRequired ? twoFactorPathFor(destination) : destination;
}
