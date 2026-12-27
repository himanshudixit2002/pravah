import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/env';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE_SECONDS, isAppLocale } from '@/i18n/config';
import { negotiateLocale } from '@/i18n/negotiate';
import { DEFAULT_SIGNED_IN_PATH, isGuestOnlyPath, isProtectedPath } from '@/lib/routing/paths';
import { NEXT_PARAM, safeRedirectPath, signInPathFor } from '@/lib/routing/redirect';
import { refreshSupabaseSession, type SessionRefresh } from '@/lib/supabase/proxy';
import {
  buildContentSecurityPolicy,
  createNonce,
  sentryOriginFromDsn,
} from '@/server/security/csp';
import {
  CORRELATION_ID_HEADER,
  NONCE_HEADER,
  acceptCorrelationId,
} from '@/server/security/request-headers';

const IS_DEV = process.env.NODE_ENV === 'development';

/**
 * Runs before every page render (see `config.matcher`):
 * 1. refreshes the Supabase session and copies refreshed cookies onto the response;
 * 2. sends anonymous visitors of protected areas to sign-in, and signed-in users away from
 *    sign-in/sign-up;
 * 3. stores the negotiated locale in a cookie on the first visit (no locale in URLs);
 * 4. sets a per-request CSP nonce and a correlation id for the render.
 *
 * Authorization is still checked again in every layout, Server Action and Route Handler.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const nonce = createNonce();
  const correlationId = acceptCorrelationId(request.headers.get(CORRELATION_ID_HEADER), () =>
    crypto.randomUUID(),
  );

  const storedLocale = request.cookies.get(LOCALE_COOKIE)?.value;
  const negotiatedLocale = isAppLocale(storedLocale)
    ? null
    : negotiateLocale({
        cookie: null,
        acceptLanguage: request.headers.get('accept-language'),
        fallback: env.NEXT_PUBLIC_DEFAULT_LOCALE,
      });
  if (negotiatedLocale) request.cookies.set(LOCALE_COOKIE, negotiatedLocale);

  const session = await refreshSupabaseSession(request, {
    url: env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });

  const redirectTo = authRedirect(request, session);
  const csp = buildContentSecurityPolicy({
    nonce,
    isDev: IS_DEV,
    supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
    sentryOrigin: sentryOriginFromDsn(env.NEXT_PUBLIC_SENTRY_DSN),
    upgradeInsecureRequests: env.APP_ENV === 'staging' || env.APP_ENV === 'production',
  });

  let response: NextResponse;
  if (redirectTo) {
    response = NextResponse.redirect(new URL(redirectTo, request.url));
  } else {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set(NONCE_HEADER, nonce);
    requestHeaders.set(CORRELATION_ID_HEADER, correlationId);
    // Next.js reads the nonce from this request header and stamps it on every framework script.
    requestHeaders.set('Content-Security-Policy', csp);
    response = NextResponse.next({ request: { headers: requestHeaders } });
    response.headers.set('Content-Security-Policy', csp);
  }

  for (const cookie of session.cookies) {
    response.cookies.set(cookie.name, cookie.value, cookie.options);
  }
  for (const [key, value] of Object.entries(session.headers)) {
    response.headers.set(key, value);
  }
  if (negotiatedLocale) {
    response.cookies.set(LOCALE_COOKIE, negotiatedLocale, {
      path: '/',
      sameSite: 'lax',
      maxAge: LOCALE_COOKIE_MAX_AGE_SECONDS,
    });
  }
  response.headers.set(CORRELATION_ID_HEADER, correlationId);
  return response;
}

function authRedirect(request: NextRequest, session: SessionRefresh): string | null {
  const { pathname, search, searchParams } = request.nextUrl;
  if (!session.userId && isProtectedPath(pathname)) {
    return signInPathFor(`${pathname}${search}`);
  }
  if (session.userId && isGuestOnlyPath(pathname)) {
    const next = safeRedirectPath(searchParams.get(NEXT_PARAM));
    return next && !isGuestOnlyPath(new URL(next, request.url).pathname)
      ? next
      : DEFAULT_SIGNED_IN_PATH;
  }
  return null;
}

export const config = {
  matcher: [
    {
      // Pages and Server Actions only: Route Handlers, static files, image optimisation and
      // metadata files skip the proxy. Prefetches skip it too (their pages re-check auth).
      source:
        '/((?!api/|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:png|jpg|jpeg|gif|webp|avif|svg|ico|txt|xml|woff2?)$).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
