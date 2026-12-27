import 'server-only';
import { type AuthSession } from '@pravah/identity-access';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { needsSecondFactor } from '@/lib/auth/assurance';
import { isTwoFactorPath, signInPathFor, twoFactorPathFor } from '@/lib/routing/redirect';
import { getContainer } from './container';

/**
 * The signed-in user's session for this request, or null. Read once per request (`React.cache`)
 * through identity-access's auth gateway, which confirms the cookie's token with the auth server,
 * so a forged cookie never counts as signed in.
 */
export const getSession = cache(async (): Promise<AuthSession | null> => {
  const { identity, platform } = await getContainer();
  const session = await identity.auth.getSession();
  if (session.ok) return session.value;
  // A refresh token that was revoked or already used: treat the visitor as signed out.
  platform.logger.warn('session could not be restored', { code: session.error.code });
  return null;
});

/**
 * The session, or a redirect to sign-in that returns to `returnTo` afterwards. Layouts and pages
 * call this even though the proxy already guards their area: defence in depth, and the proxy does
 * not run for prefetches.
 *
 * An account with a verified second factor whose session has not answered it yet (`aal1`) goes to
 * `/two-factor` first. This is checked here, on the session the auth server just verified, rather
 * than in the proxy, which only has the cookie's unverified copy of the user's factors. The
 * challenge page passes its own path as `returnTo`, so it gets the session instead of a redirect
 * to itself.
 */
export async function requireUser(returnTo: string): Promise<AuthSession> {
  const session = await getSession();
  if (!session) redirect(signInPathFor(returnTo));
  if (needsSecondFactor(session) && !isTwoFactorPath(returnTo)) {
    redirect(twoFactorPathFor(returnTo));
  }
  return session;
}
