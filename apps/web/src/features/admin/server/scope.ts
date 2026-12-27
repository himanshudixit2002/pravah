import 'server-only';
import { type AuthSession } from '@pravah/identity-access';
import { type ActorContext, type AsyncResult, type DomainError, type Result } from '@pravah/kernel';
import { type PlatformAdminModule } from '@pravah/platform-admin';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { signInPathFor } from '@/lib/routing/redirect';
import { requirePlatformAdmin, type RequestActor } from '@/server/actor';
import { getContainer, type Container } from '@/server/container';
import { QueryFailedError } from '@/server/query';
import { ADMIN_ROOT } from '../shared/paths';
import { getPlatformAdmin } from './platform-admin';

/** Everything an admin page reads with: the admin, the container and the platform-admin module. */
export interface AdminScope {
  readonly actor: RequestActor & { readonly session: AuthSession };
  readonly ctx: ActorContext;
  readonly container: Container;
  readonly platformAdmin: PlatformAdminModule;
}

/**
 * The admin scope for this request. The admin layout already required a platform admin; asking
 * again is free (`React.cache`) and keeps every page safe on its own (a 404 for anyone else).
 */
export const loadAdminScope = cache(async (): Promise<AdminScope> => {
  const [actor, container, platformAdmin] = await Promise.all([
    requirePlatformAdmin(),
    getContainer(),
    getPlatformAdmin(),
  ]);
  return { actor, ctx: actor.ctx, container, platformAdmin };
});

/** Codes that mean "nothing here for you": the page answers with a 404. */
const NOT_FOUND_CODES = new Set([
  'NOT_FOUND',
  'FORBIDDEN',
  'VALIDATION_FAILED',
  'ADMIN_BUSINESS_NOT_FOUND',
  'ADMIN_VERIFICATION_NOT_FOUND',
  'BILLING_PLAN_NOT_FOUND',
]);

/**
 * The value of a page read, or the right response: a lost session goes to sign-in, "not found"
 * and "not allowed" become a 404, anything else reaches the route's `error.tsx`.
 */
export function valueOrFail<T>(result: Result<T, DomainError>, returnTo: string = ADMIN_ROOT): T {
  if (result.ok) return result.value;
  const { code } = result.error;
  if (code === 'UNAUTHENTICATED' || code === 'IDENTITY_SESSION_MISSING') {
    redirect(signInPathFor(returnTo));
  }
  if (NOT_FOUND_CODES.has(code)) notFound();
  throw new QueryFailedError(code);
}

/** The value of an optional read (a side panel), or null when it failed for any reason. */
export function valueOrNull<T>(result: Result<T, DomainError>): T | null {
  return result.ok ? result.value : null;
}

/** Runs one read in the admin scope and unwraps it like `valueOrFail`. */
export async function adminQuery<T>(
  run: (scope: AdminScope) => AsyncResult<T>,
  returnTo?: string,
): Promise<T> {
  const scope = await loadAdminScope();
  return valueOrFail(await run(scope), returnTo);
}
