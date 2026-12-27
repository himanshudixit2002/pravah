import { EmailSchema, isSignInMethod, type AuthSession } from '@pravah/identity-access';
import { Phone } from '@pravah/kernel';
import { type EmailOtpType } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { getLocale } from 'next-intl/server';
import { isAppLocale } from '@/i18n/config';
import { needsSecondFactor } from '@/lib/auth/assurance';
import { clientIp, describeDevice } from '@/lib/device';
import { DEFAULT_SIGNED_IN_PATH, ROUTES } from '@/lib/routing/paths';
import {
  CALLBACK_METHOD_PARAM,
  NEXT_PARAM,
  safeRedirectPath,
  twoFactorPathFor,
} from '@/lib/routing/redirect';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getRequestActor } from '@/server/actor';
import { getContainer } from '@/server/container';

const EMAIL_OTP_TYPES: readonly EmailOtpType[] = [
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
  'email',
];

function isEmailOtpType(value: string | null): value is EmailOtpType {
  return value !== null && (EMAIL_OTP_TYPES as readonly string[]).includes(value);
}

/** The contracts take a valid email and an E.164 phone; Supabase stores phones without the `+`. */
function contactOf(session: AuthSession): { email: string | null; phone: string | null } {
  const { email, phone } = session.user;
  const parsedPhone = phone ? Phone.create(phone) : null;
  return {
    email: email !== null && EmailSchema.safeParse(email).success ? email : null,
    phone: parsedPhone?.ok ? parsedPhone.value.e164 : null,
  };
}

/**
 * Where Supabase sends users back: OAuth (Google) and magic links with a PKCE `code`, email
 * confirmations and recovery links with a `token_hash`. Exchanges it for the cookie session, then:
 * completes registration when the link names its sign-in method (`?method=`; `RegisterUser` is
 * idempotent and emits `UserRegistered` once), records the device (new-login alerts) and continues
 * to `next` (same-origin only), through `/two-factor` when the account has a second factor.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = request.nextUrl;
  const next = safeRedirectPath(searchParams.get(NEXT_PARAM)) ?? DEFAULT_SIGNED_IN_PATH;
  const code = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type');

  const supabase = await createSupabaseServerClient();
  let error: unknown = 'missing code';
  if (code) {
    ({ error } = await supabase.auth.exchangeCodeForSession(code));
  } else if (tokenHash && isEmailOtpType(type)) {
    ({ error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash }));
  }
  if (error) {
    return NextResponse.redirect(new URL(`${ROUTES.signIn}?error=callback`, request.url));
  }

  const [actor, { identity, platform }, locale] = await Promise.all([
    getRequestActor(),
    getContainer(),
    getLocale(),
  ]);
  if (!actor.session) return NextResponse.redirect(new URL(next, request.url));

  const method = searchParams.get(CALLBACK_METHOD_PARAM);
  if (isSignInMethod(method)) {
    const registered = await identity.module.registerUser.execute(
      { method, ...contactOf(actor.session), ...(isAppLocale(locale) ? { locale } : {}) },
      actor.ctx,
    );
    // Bookkeeping like the device list below: it must never block signing in.
    if (!registered.ok) {
      platform.logger.warn('registration not completed', { code: registered.error.code });
    }
  }
  const recorded = await identity.module.recordLogin.execute(
    {
      supabaseSessionId: actor.session.sessionId,
      deviceLabel: describeDevice(request.headers.get('user-agent')),
      platform: 'web',
      userAgent: request.headers.get('user-agent')?.slice(0, 512) ?? null,
      ipAddress: clientIp(request.headers),
    },
    actor.ctx,
  );
  // The device list is a convenience: a failed write must never block signing in.
  if (!recorded.ok) platform.logger.warn('login not recorded', { code: recorded.error.code });

  const destination = needsSecondFactor(actor.session) ? twoFactorPathFor(next) : next;
  return NextResponse.redirect(new URL(destination, request.url));
}
