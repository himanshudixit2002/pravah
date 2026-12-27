import 'server-only';
import {
  IdentityErrors,
  type IdentityAccessModule,
  type Locale,
  type SignInMethod,
  type VerifyOtpInput,
} from '@pravah/identity-access';
import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { buildCallbackUrl } from '../lib/callback-url';
import { cooldownRemaining } from '../lib/cooldown';
import { AFTER_SIGN_UP_PATH, afterSignIn, safeNext } from '../lib/destinations';
import { type PendingVerification } from '../lib/pending-verification';
import { completeSignIn, type RequestDevice } from './complete-sign-in';

/** What the sign-in and sign-up flows need from the request. Tests pass in-memory modules. */
export interface AuthFlowDeps {
  readonly identity: IdentityAccessModule;
  /** The request's context (anonymous before the first factor succeeds). */
  readonly ctx: ActorContext;
  readonly device: RequestDevice;
  readonly locale: Locale;
  /** Absolute origin for links Supabase e-mails or redirects to (`NEXT_PUBLIC_APP_URL`). */
  readonly appUrl: string;
}

export interface Redirect {
  readonly redirectTo: string;
}

export type Purpose = PendingVerification['purpose'];

/** Sign-up continues to the onboarding wizard; sign-in to the shell's landing page. */
function fallbackFor(purpose: Purpose): string | undefined {
  return purpose === 'sign-up' ? AFTER_SIGN_UP_PATH : undefined;
}

function callbackFor(
  deps: AuthFlowDeps,
  next: string | null,
  purpose: Purpose,
  method: SignInMethod,
): string {
  return buildCallbackUrl(deps.appUrl, {
    next: safeNext(next) ?? fallbackFor(purpose) ?? null,
    method,
  });
}

export async function signInWithPasswordFlow(
  deps: AuthFlowDeps,
  input: { readonly email: string; readonly password: string; readonly next: string | null },
): AsyncResult<Redirect> {
  const session = await deps.identity.auth.signInWithPassword.execute(
    { credentials: { email: input.email, password: input.password } },
    deps.ctx,
  );
  if (!session.ok) return session;
  const done = await completeSignIn(deps.identity, deps.ctx, {
    session: session.value,
    method: 'password',
    device: deps.device,
    registration: null,
  });
  return ok({ redirectTo: afterSignIn({ next: input.next, mfaRequired: done.mfaRequired }) });
}

export interface SendCodeInput {
  readonly next: string | null;
  readonly purpose: Purpose;
  readonly displayName?: string | null;
  readonly marketingConsent?: boolean;
}

function pending(
  deps: AuthFlowDeps,
  channel: PendingVerification['channel'],
  target: string,
  input: SendCodeInput,
  confirmation = false,
): PendingVerification {
  return {
    channel,
    target,
    purpose: input.purpose,
    confirmation,
    sentAt: deps.ctx.clock.now().getTime(),
    next: safeNext(input.next),
    displayName: input.displayName ?? null,
    marketingConsent: input.marketingConsent ?? false,
  };
}

/** E-mails a link that signs in (or creates the account); the mail carries a 6-digit code too. */
export async function sendMagicLinkFlow(
  deps: AuthFlowDeps,
  input: SendCodeInput & { readonly email: string },
): AsyncResult<PendingVerification> {
  const sent = await deps.identity.auth.sendMagicLink.execute(
    { email: input.email, redirectTo: callbackFor(deps, input.next, input.purpose, 'magic_link') },
    deps.ctx,
  );
  if (!sent.ok) return sent;
  return ok(pending(deps, 'email', input.email, input));
}

/** Texts a 6-digit code (Supabase creates the account on first verification). */
export async function sendPhoneOtpFlow(
  deps: AuthFlowDeps,
  input: SendCodeInput & { readonly phone: string },
): AsyncResult<PendingVerification> {
  const sent = await deps.identity.auth.sendPhoneOtp.execute({ phone: input.phone }, deps.ctx);
  if (!sent.ok) return sent;
  return ok(pending(deps, 'sms', input.phone, input));
}

/** Sends the code again once the cooldown is over; returns the pending state with the new time. */
export async function resendCodeFlow(
  deps: AuthFlowDeps,
  current: PendingVerification,
): AsyncResult<PendingVerification> {
  const now = deps.ctx.clock.now().getTime();
  const waitSeconds = cooldownRemaining(current.sentAt, now);
  if (waitSeconds > 0) return err(IdentityErrors.RateLimited({ retryAfterSeconds: waitSeconds }));
  const sent =
    current.channel === 'sms'
      ? await deps.identity.auth.sendPhoneOtp.execute({ phone: current.target }, deps.ctx)
      : await deps.identity.auth.sendMagicLink.execute(
          {
            email: current.target,
            redirectTo: callbackFor(deps, current.next, current.purpose, 'magic_link'),
          },
          deps.ctx,
        );
  if (!sent.ok) return sent;
  return ok({ ...current, sentAt: now });
}

/** Checks the code against the pending phone or e-mail, then completes the sign-in. */
export async function verifyCodeFlow(
  deps: AuthFlowDeps,
  current: PendingVerification,
  code: string,
): AsyncResult<Redirect> {
  const request: VerifyOtpInput =
    current.channel === 'sms'
      ? { type: 'sms', phone: current.target, token: code }
      : { type: 'email', email: current.target, token: code };
  const session = await deps.identity.auth.verifyOtp.execute(request, deps.ctx);
  if (!session.ok) return session;
  const done = await completeSignIn(deps.identity, deps.ctx, {
    session: session.value,
    method: current.channel === 'sms' ? 'phone_otp' : 'magic_link',
    device: deps.device,
    registration: {
      displayName: current.displayName,
      marketingConsent: current.marketingConsent,
      locale: deps.locale,
    },
  });
  return ok({
    redirectTo: afterSignIn({
      next: current.next,
      mfaRequired: done.mfaRequired,
      ...(current.purpose === 'sign-up' ? { fallback: AFTER_SIGN_UP_PATH } : {}),
    }),
  });
}

export type SignUpOutcome =
  | { readonly kind: 'signed-in'; readonly redirectTo: string }
  /** E-mail confirmation is on: nothing is signed in until the link (or code) is used. */
  | { readonly kind: 'confirm-email'; readonly pending: PendingVerification };

export async function signUpWithPasswordFlow(
  deps: AuthFlowDeps,
  input: {
    readonly displayName: string;
    readonly email: string;
    readonly password: string;
    readonly marketingConsent: boolean;
    readonly next: string | null;
  },
): AsyncResult<SignUpOutcome> {
  const outcome = await deps.identity.auth.signUpWithPassword.execute(
    {
      credentials: { email: input.email, password: input.password },
      displayName: input.displayName,
      emailRedirectTo: callbackFor(deps, input.next, 'sign-up', 'password'),
    },
    deps.ctx,
  );
  if (!outcome.ok) return outcome;
  if (outcome.value.session === null) {
    return ok({
      kind: 'confirm-email',
      pending: pending(deps, 'email', input.email, { ...input, purpose: 'sign-up' }, true),
    });
  }
  const done = await completeSignIn(deps.identity, deps.ctx, {
    session: outcome.value.session,
    method: 'password',
    device: deps.device,
    registration: {
      displayName: input.displayName,
      marketingConsent: input.marketingConsent,
      locale: deps.locale,
    },
  });
  return ok({
    kind: 'signed-in',
    redirectTo: afterSignIn({
      next: input.next,
      mfaRequired: done.mfaRequired,
      fallback: AFTER_SIGN_UP_PATH,
    }),
  });
}

/** The Google consent URL; the browser comes back through `/auth/callback`. */
export async function startGoogleSignInFlow(
  deps: AuthFlowDeps,
  input: { readonly next: string | null; readonly purpose: Purpose },
): AsyncResult<Redirect> {
  const start = await deps.identity.auth.startGoogleSignIn.execute(
    { redirectTo: callbackFor(deps, input.next, input.purpose, 'google') },
    deps.ctx,
  );
  if (!start.ok) return start;
  return ok({ redirectTo: start.value.url });
}
