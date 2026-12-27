import { z } from 'zod';

/** Supabase's authenticator assurance levels: `aal2` once a second factor has been answered. */
export type AssuranceLevel = 'aal1' | 'aal2';

const AssuranceClaimsSchema = z.object({ aal: z.enum(['aal1', 'aal2']) });

/**
 * The `aal` claim of an access token. Only trustworthy for a token the auth server has just
 * accepted (`getSession()` in `src/server/session.ts` verifies it); returns null when absent or
 * unreadable.
 */
export function assuranceLevelOf(accessToken: string): AssuranceLevel | null {
  const payload = accessToken.split('.')[1];
  if (!payload) return null;
  try {
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    const claims = AssuranceClaimsSchema.safeParse(JSON.parse(json));
    return claims.success ? claims.data.aal : null;
  } catch {
    return null;
  }
}

export interface AssuranceSubject {
  readonly accessToken: string;
  readonly user: { readonly mfaEnrolled: boolean };
}

/**
 * An account with a verified second factor whose session has not answered it yet: everything but
 * the two-factor challenge waits until it does.
 */
export function needsSecondFactor(session: AssuranceSubject): boolean {
  return session.user.mfaEnrolled && assuranceLevelOf(session.accessToken) !== 'aal2';
}
