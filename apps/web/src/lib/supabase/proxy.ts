import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { type NextRequest } from 'next/server';
import { REMEMBER_DEVICE_COOKIE, authCookieOptions, remembersDevice } from './auth-cookies';

export interface CookieToSet {
  readonly name: string;
  readonly value: string;
  readonly options: CookieOptions;
}

export interface SessionRefresh {
  /** The signed-in user's id, or null. Verified by the auth server, never read blindly from a cookie. */
  readonly userId: string | null;
  /** Refreshed auth cookies; the proxy copies them onto whatever response it returns. */
  readonly cookies: readonly CookieToSet[];
  /** No-store headers Supabase requires on responses that set auth cookies. */
  readonly headers: Readonly<Record<string, string>>;
}

export interface SupabaseProxyConfig {
  readonly url: string;
  readonly anonKey: string;
}

/**
 * Refreshes the Supabase session once per navigation, before anything renders (the middleware
 * pattern `@supabase/ssr` requires). New cookies are written to the request too, so the render
 * that follows sees the refreshed session.
 */
export async function refreshSupabaseSession(
  request: NextRequest,
  config: SupabaseProxyConfig,
): Promise<SessionRefresh> {
  const cookies: CookieToSet[] = [];
  const headers: Record<string, string> = {};
  const rememberDevice = remembersDevice(request.cookies.get(REMEMBER_DEVICE_COOKIE)?.value);
  const supabase = createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, cacheHeaders) => {
        for (const cookie of cookiesToSet) {
          request.cookies.set(cookie.name, cookie.value);
          cookies.push({ ...cookie, options: authCookieOptions(cookie, rememberDevice) });
        }
        Object.assign(headers, cacheHeaders);
      },
    },
  });
  // `getClaims` refreshes an expired access token (through `setAll`) and verifies the JWT.
  const { data, error } = await supabase.auth.getClaims();
  const subject = error ? null : data?.claims.sub;
  return { userId: typeof subject === 'string' ? subject : null, cookies, headers };
}
