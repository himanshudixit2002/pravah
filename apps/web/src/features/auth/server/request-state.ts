import 'server-only';
import { isLocale, type Locale } from '@pravah/identity-access';
import { cookies, headers } from 'next/headers';
import { getLocale } from 'next-intl/server';
import { env } from '@/env';
import { clientIp, describeDevice } from '@/lib/device';
import { REMEMBER_DEVICE_COOKIE } from '@/lib/supabase/auth-cookies';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { SupabasePasswordRecovery, type PasswordRecovery } from '../lib/password-recovery';
import {
  PENDING_VERIFICATION_COOKIE,
  PENDING_VERIFICATION_MAX_AGE_SECONDS,
  decodePendingVerification,
  encodePendingVerification,
  type PendingVerification,
} from '../lib/pending-verification';
import { type RequestDevice } from './complete-sign-in';

/** Cookies set over HTTPS only where the app is served over HTTPS. */
const SECURE_COOKIES = env.APP_ENV === 'staging' || env.APP_ENV === 'production';

/** The browser behind this request: label, user agent and client address. */
export async function requestDevice(): Promise<RequestDevice> {
  const headerStore = await headers();
  const userAgent = headerStore.get('user-agent');
  return {
    userAgent: userAgent?.slice(0, 512) ?? null,
    ipAddress: clientIp(headerStore),
    deviceLabel: describeDevice(userAgent),
  };
}

/** The negotiated UI language, stored as the new profile's preference. */
export async function requestLocale(): Promise<Locale> {
  const locale = await getLocale();
  return isLocale(locale) ? locale : 'en-IN';
}

export async function readPendingVerification(): Promise<PendingVerification | null> {
  return decodePendingVerification((await cookies()).get(PENDING_VERIFICATION_COOKIE)?.value);
}

/** Server Actions only (Server Components cannot write cookies). */
export async function writePendingVerification(value: PendingVerification): Promise<void> {
  (await cookies()).set(PENDING_VERIFICATION_COOKIE, encodePendingVerification(value), {
    httpOnly: true,
    sameSite: 'lax',
    secure: SECURE_COOKIES,
    path: '/',
    maxAge: PENDING_VERIFICATION_MAX_AGE_SECONDS,
  });
}

export async function clearPendingVerification(): Promise<void> {
  (await cookies()).delete(PENDING_VERIFICATION_COOKIE);
}

/**
 * "Keep me signed in". Set before signing in: while the browser-session marker is `0`, the
 * server client and the proxy write the Supabase auth cookies without an expiry
 * (`src/lib/supabase/auth-cookies.ts`), so the session ends when the browser closes.
 */
export async function applyRememberDevice(remember: boolean): Promise<void> {
  const cookieStore = await cookies();
  if (remember) {
    cookieStore.delete(REMEMBER_DEVICE_COOKIE);
    return;
  }
  cookieStore.set(REMEMBER_DEVICE_COOKIE, '0', {
    httpOnly: true,
    sameSite: 'lax',
    secure: SECURE_COOKIES,
    path: '/',
  });
}

/** Password recovery on the request's cookie session (the recovery session for updates). */
export async function getPasswordRecovery(): Promise<PasswordRecovery> {
  return new SupabasePasswordRecovery((await createSupabaseServerClient()).auth);
}
