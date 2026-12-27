import 'server-only';
import { type ActorContext } from '@pravah/kernel';
import {
  isWellFormedToken,
  type ImpersonationGrantDto,
  type PlatformAdminModule,
} from '@pravah/platform-admin';
import { cookies } from 'next/headers';
import { env } from '@/env';

/**
 * The "view as" token lives only in this http-only cookie (ADR-0129): it never reaches client
 * JavaScript, a URL or a log. It expires with the session's 30-minute time box; the database
 * re-checks it on every validation (ended, expired, admin revoked, member removed).
 */
export const IMPERSONATION_COOKIE = 'pravah-view-as';

/** The raw token of this browser's view-as session, when it carries a well-formed one. */
export async function readImpersonationToken(): Promise<string | null> {
  const value = (await cookies()).get(IMPERSONATION_COOKIE)?.value;
  return value !== undefined && isWellFormedToken(value) ? value : null;
}

/** Server Actions only (cookies can be written there, not while rendering). */
export async function writeImpersonationToken(token: string, expiresAt: Date): Promise<void> {
  (await cookies()).set(IMPERSONATION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NEXT_PUBLIC_APP_URL.startsWith('https://'),
    expires: expiresAt,
  });
}

/** Server Actions only. */
export async function clearImpersonationToken(): Promise<void> {
  (await cookies()).delete(IMPERSONATION_COOKIE);
}

/**
 * The grant behind this browser's token, or null when there is none or it no longer validates.
 * Validation runs with the admin's own context (the admin who started a session may validate it;
 * the database session stays the admin's while viewing, ADR-0129).
 */
export async function currentImpersonation(
  platformAdmin: PlatformAdminModule,
  ctx: ActorContext,
): Promise<ImpersonationGrantDto | null> {
  const token = await readImpersonationToken();
  if (token === null) return null;
  const grant = await platformAdmin.useCases.validateImpersonationToken.execute({ token }, ctx);
  return grant.ok ? grant.value : null;
}
