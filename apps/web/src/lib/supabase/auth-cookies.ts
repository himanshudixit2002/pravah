import { type CookieOptions } from '@supabase/ssr';

/**
 * Browser-session marker the sign-in form sets to `0` when "Keep me signed in" is unticked. While
 * it is `0`, every write of the Supabase auth cookies (sign-in, the proxy's hourly refresh) drops
 * their expiry, so the session ends when the browser closes instead of lasting 400 days.
 */
export const REMEMBER_DEVICE_COOKIE = 'pravah-remember-device';

/** `sb-<ref>-auth-token` and its chunks (`.0`, `.1`), never the PKCE `-code-verifier` cookie. */
const SUPABASE_AUTH_COOKIE = /^sb-.+-auth-token(?:\.\d+)?$/;

export function isSupabaseAuthCookie(name: string): boolean {
  return SUPABASE_AUTH_COOKIE.test(name);
}

export function remembersDevice(markerValue: string | undefined): boolean {
  return markerValue !== '0';
}

/**
 * The options to write an auth cookie with: unchanged when the device is remembered, for other
 * cookies and for deletions (an empty value or `maxAge: 0` must keep expiring the cookie);
 * otherwise without `maxAge`/`expires`, which makes it a browser-session cookie.
 */
export function authCookieOptions(
  cookie: { readonly name: string; readonly value: string; readonly options: CookieOptions },
  rememberDevice: boolean,
): CookieOptions {
  const { name, value, options } = cookie;
  if (rememberDevice || !isSupabaseAuthCookie(name) || value === '' || options.maxAge === 0) {
    return options;
  }
  const sessionOnly: CookieOptions = { ...options };
  delete sessionOnly.maxAge;
  delete sessionOnly.expires;
  return sessionOnly;
}
