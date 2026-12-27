import { type SignInMethod } from '@pravah/identity-access';
import { ROUTES } from '@/lib/routing/paths';
import { CALLBACK_METHOD_PARAM, NEXT_PARAM } from '@/lib/routing/redirect';
import { safeNext } from './destinations';

export interface CallbackUrlOptions {
  readonly next: string | null;
  readonly method?: SignInMethod;
}

/**
 * The absolute URL Supabase sends magic links, confirmation and recovery links and Google back to:
 * the shell's `/auth/callback`, which exchanges the code for the cookie session, completes the
 * registration for the named `method` and continues to `next` (same-origin only, re-checked).
 */
export function buildCallbackUrl(appUrl: string, { next, method }: CallbackUrlOptions): string {
  const url = new URL(ROUTES.authCallback, appUrl);
  const safe = safeNext(next);
  if (safe) url.searchParams.set(NEXT_PARAM, safe);
  if (method) url.searchParams.set(CALLBACK_METHOD_PARAM, method);
  return url.toString();
}
