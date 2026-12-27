import 'server-only';
import {
  EmailSchema,
  type AuthSessionDto,
  type IdentityAccessModule,
  type Locale,
  type SignInMethod,
} from '@pravah/identity-access';
import { Phone, asId, createActorContext, type ActorContext } from '@pravah/kernel';

/** The browser a sign-in came from, for the device list and new-login alerts. */
export interface RequestDevice {
  readonly userAgent: string | null;
  readonly ipAddress: string | null;
  /** "Chrome on macOS". */
  readonly deviceLabel: string | null;
}

/** Details a sign-up collected; applied the first time the account's profile is completed. */
export interface Registration {
  readonly displayName: string | null;
  readonly marketingConsent: boolean;
  readonly locale: Locale;
}

export interface CompleteSignInInput {
  readonly session: AuthSessionDto;
  readonly method: SignInMethod;
  readonly device: RequestDevice;
  /** Present for flows that may have just created the account (sign-up, OTP, e-mail code). */
  readonly registration: Registration | null;
}

export interface CompletedSignIn {
  /** The new user's context (no organization yet). */
  readonly ctx: ActorContext;
  /** A verified second factor exists: the session must pass `/two-factor` before anything else. */
  readonly mfaRequired: boolean;
}

/** The request context, now acting as the user who just signed in. */
export function signedInContext(base: ActorContext, userId: string): ActorContext {
  return createActorContext({
    actorId: asId<'UserId'>(userId),
    correlationId: base.correlationId,
    clock: base.clock,
    logger: base.logger.child({ actorId: userId }),
  });
}

/** Supabase stores phones without the `+`; the contracts want E.164. */
function contactOf(session: AuthSessionDto): { email: string | null; phone: string | null } {
  const email =
    session.user.email !== null && EmailSchema.safeParse(session.user.email).success
      ? session.user.email
      : null;
  const phone = session.user.phone ? Phone.create(session.user.phone) : null;
  return { email, phone: phone?.ok ? phone.value.e164 : null };
}

async function register(
  identity: IdentityAccessModule,
  ctx: ActorContext,
  input: CompleteSignInInput & { readonly registration: Registration },
): Promise<void> {
  const { email, phone } = contactOf(input.session);
  const registered = await identity.registerUser.execute(
    {
      method: input.method,
      ...(input.registration.displayName ? { displayName: input.registration.displayName } : {}),
      email,
      phone,
      locale: input.registration.locale,
    },
    ctx,
  );
  if (!registered.ok) {
    ctx.logger.warn('profile registration not completed', { code: registered.error.code });
    return;
  }
  const { profile } = registered.value;
  if (!input.registration.marketingConsent || profile.marketingConsent) return;
  const consent = await identity.updateProfile.execute(
    { marketingConsent: true, expectedVersion: profile.version },
    ctx,
  );
  if (!consent.ok) ctx.logger.warn('marketing consent not recorded', { code: consent.error.code });
}

/**
 * What every successful first factor does next: complete the profile when the flow may have
 * created the account (`RegisterUser` is idempotent and emits `UserRegistered` once), record the
 * device (`RecordLogin` feeds the session list and new-login alerts) and report whether the
 * two-factor challenge comes next. Bookkeeping failures are logged, never block the sign-in.
 */
export async function completeSignIn(
  identity: IdentityAccessModule,
  base: ActorContext,
  input: CompleteSignInInput,
): Promise<CompletedSignIn> {
  const ctx = signedInContext(base, input.session.user.id);
  if (input.registration)
    await register(identity, ctx, { ...input, registration: input.registration });
  const recorded = await identity.recordLogin.execute(
    {
      supabaseSessionId: input.session.sessionId,
      deviceLabel: input.device.deviceLabel,
      platform: 'web',
      userAgent: input.device.userAgent,
      ipAddress: input.device.ipAddress,
    },
    ctx,
  );
  if (!recorded.ok) ctx.logger.warn('login not recorded', { code: recorded.error.code });
  return { ctx, mfaRequired: input.session.user.mfaEnrolled };
}
