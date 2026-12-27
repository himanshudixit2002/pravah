'use server';

import { IdentityErrors, type TotpEnrollmentDto } from '@pravah/identity-access';
import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import type { Route } from 'next';
import { RedirectType, redirect } from 'next/navigation';
import { z } from 'zod';
import { env } from '@/env';
import { needsSecondFactor } from '@/lib/auth/assurance';
import { twoFactorPathFor } from '@/lib/routing/redirect';
import { defineAction, type ActionContext } from '@/server/action';
import {
  AcceptInviteSchema,
  ConfirmTotpEnrollmentSchema,
  ForgotPasswordSchema,
  MagicLinkSignInSchema,
  MagicLinkSignUpSchema,
  NextFieldSchema,
  PasswordSignInSchema,
  PasswordSignUpSchema,
  PhoneOtpSignInSchema,
  PhoneOtpSignUpSchema,
  ResetPasswordSchema,
  TwoFactorSchema,
  VerifyCodeSchema,
} from '../schemas';
import {
  acceptInviteFlow,
  confirmTotpEnrollmentFlow,
  requestPasswordResetFlow,
  startTotpEnrollmentFlow,
  updatePasswordFlow,
  verifyTwoFactorFlow,
} from './account-flows';
import {
  resendCodeFlow,
  sendMagicLinkFlow,
  sendPhoneOtpFlow,
  signInWithPasswordFlow,
  signUpWithPasswordFlow,
  startGoogleSignInFlow,
  verifyCodeFlow,
  type AuthFlowDeps,
} from './flows';
import {
  applyRememberDevice,
  clearPendingVerification,
  getPasswordRecovery,
  readPendingVerification,
  requestDevice,
  requestLocale,
  writePendingVerification,
} from './request-state';
import { AUTH_ROUTES, withNext } from '../lib/destinations';
import { type PendingVerification } from '../lib/pending-verification';

/**
 * The auth surface's Server Actions. Each validates its input with the form's schema, runs a flow
 * (`./flows`, `./account-flows`) through the request's container and ends in a redirect, so the
 * next page renders with the new session cookies. Failures come back as translated `ActionError`s.
 */

type RedirectOnly = Promise<Result<never, DomainError>>;

async function flowDeps(context: ActionContext): Promise<AuthFlowDeps> {
  const [container, actor, device, locale] = await Promise.all([
    context.container(),
    context.actor(),
    requestDevice(),
    requestLocale(),
  ]);
  return {
    identity: container.identity.module,
    ctx: actor.ctx,
    device,
    locale,
    appUrl: env.NEXT_PUBLIC_APP_URL,
  };
}

function go(path: string): never {
  // reason: flows only produce same-origin paths (`safeNext`) or the provider's consent URL.
  redirect(path as Route, RedirectType.replace);
}

async function awaitCode(sent: Result<PendingVerification, DomainError>): RedirectOnly {
  if (!sent.ok) return sent;
  await writePendingVerification(sent.value);
  go(AUTH_ROUTES.verify);
}

export const signInWithPassword = defineAction(
  PasswordSignInSchema,
  async (input, context): RedirectOnly => {
    // The marker must exist before the session cookies are written (read at write time).
    await applyRememberDevice(input.rememberDevice);
    const signedIn = await signInWithPasswordFlow(await flowDeps(context), input);
    if (!signedIn.ok) return signedIn;
    go(signedIn.value.redirectTo);
  },
  { name: 'auth.signInWithPassword' },
);

export const sendSignInLink = defineAction(
  MagicLinkSignInSchema,
  async (input, context): RedirectOnly =>
    awaitCode(await sendMagicLinkFlow(await flowDeps(context), { ...input, purpose: 'sign-in' })),
  { name: 'auth.sendSignInLink' },
);

export const sendSignInCode = defineAction(
  PhoneOtpSignInSchema,
  async (input, context): RedirectOnly =>
    awaitCode(await sendPhoneOtpFlow(await flowDeps(context), { ...input, purpose: 'sign-in' })),
  { name: 'auth.sendSignInCode' },
);

export const signUpWithPassword = defineAction(
  PasswordSignUpSchema,
  async (input, context): RedirectOnly => {
    const outcome = await signUpWithPasswordFlow(await flowDeps(context), input);
    if (!outcome.ok) return outcome;
    if (outcome.value.kind === 'confirm-email') {
      await writePendingVerification(outcome.value.pending);
      go(AUTH_ROUTES.verify);
    }
    go(outcome.value.redirectTo);
  },
  { name: 'auth.signUpWithPassword' },
);

export const sendSignUpLink = defineAction(
  MagicLinkSignUpSchema,
  async (input, context): RedirectOnly =>
    awaitCode(await sendMagicLinkFlow(await flowDeps(context), { ...input, purpose: 'sign-up' })),
  { name: 'auth.sendSignUpLink' },
);

export const sendSignUpCode = defineAction(
  PhoneOtpSignUpSchema,
  async (input, context): RedirectOnly =>
    awaitCode(await sendPhoneOtpFlow(await flowDeps(context), { ...input, purpose: 'sign-up' })),
  { name: 'auth.sendSignUpCode' },
);

export const startGoogleSignIn = defineAction(
  z.object({ next: NextFieldSchema, purpose: z.enum(['sign-in', 'sign-up']) }),
  async (input, context): RedirectOnly => {
    const start = await startGoogleSignInFlow(await flowDeps(context), input);
    if (!start.ok) return start;
    go(start.value.redirectTo);
  },
  { name: 'auth.startGoogleSignIn' },
);

export const verifyCode = defineAction(
  VerifyCodeSchema,
  async ({ code }, context): RedirectOnly => {
    const current = await readPendingVerification();
    if (!current) return err(IdentityErrors.OtpExpired({ reason: 'nothing pending' }));
    const verified = await verifyCodeFlow(await flowDeps(context), current, code);
    if (!verified.ok) return verified;
    await clearPendingVerification();
    go(verified.value.redirectTo);
  },
  { name: 'auth.verifyCode' },
);

export const resendCode = defineAction(
  z.object({}),
  async (_input, context): Promise<Result<{ readonly sentAt: number }, DomainError>> => {
    const current = await readPendingVerification();
    if (!current) return err(IdentityErrors.OtpExpired({ reason: 'nothing pending' }));
    const resent = await resendCodeFlow(await flowDeps(context), current);
    if (!resent.ok) return resent;
    await writePendingVerification(resent.value);
    return ok({ sentAt: resent.value.sentAt });
  },
  { name: 'auth.resendCode' },
);

export const requestPasswordReset = defineAction(
  ForgotPasswordSchema,
  async ({ email }): Promise<Result<{ readonly sent: true }, DomainError>> => {
    const sent = await requestPasswordResetFlow(await getPasswordRecovery(), {
      email,
      appUrl: env.NEXT_PUBLIC_APP_URL,
    });
    return sent.ok ? ok({ sent: true }) : sent;
  },
  { name: 'auth.requestPasswordReset' },
);

export const updatePassword = defineAction(
  ResetPasswordSchema,
  async ({ password }, context): RedirectOnly => {
    const [{ ctx }, recovery] = await Promise.all([context.actor(), getPasswordRecovery()]);
    const updated = await updatePasswordFlow(recovery, ctx, password);
    if (!updated.ok) return updated;
    go(updated.value.redirectTo);
  },
  { name: 'auth.updatePassword' },
);

export const verifyTwoFactor = defineAction(
  TwoFactorSchema,
  async (input, context): RedirectOnly => {
    const [container, { ctx }] = await Promise.all([context.container(), context.actor()]);
    const verified = await verifyTwoFactorFlow(container.identity.module, ctx, input);
    if (!verified.ok) return verified;
    go(verified.value.redirectTo);
  },
  { name: 'auth.verifyTwoFactor' },
);

export const acceptInvite = defineAction(
  AcceptInviteSchema,
  async ({ token }, context): RedirectOnly => {
    const [container, { ctx, session }] = await Promise.all([context.container(), context.actor()]);
    if (session && needsSecondFactor(session)) go(twoFactorPathFor(`/invite/${token}`));
    const accepted = await acceptInviteFlow(container.organizations, ctx, token);
    if (!accepted.ok) return accepted;
    go(accepted.value.redirectTo);
  },
  { name: 'auth.acceptInvite' },
);

export const startTotpEnrollment = defineAction(
  z.object({ friendlyName: z.string().trim().min(1).max(60) }),
  async ({ friendlyName }, context): Promise<Result<TotpEnrollmentDto, DomainError>> => {
    const [container, { ctx }] = await Promise.all([context.container(), context.actor()]);
    return startTotpEnrollmentFlow(container.identity.module, ctx, friendlyName);
  },
  { name: 'auth.startTotpEnrollment' },
);

export const confirmTotpEnrollment = defineAction(
  ConfirmTotpEnrollmentSchema,
  async (input, context): Promise<Result<{ readonly factorId: string }, DomainError>> => {
    const [container, { ctx }] = await Promise.all([context.container(), context.actor()]);
    return confirmTotpEnrollmentFlow(container.identity.module, ctx, input);
  },
  { name: 'auth.confirmTotpEnrollment' },
);

/** Signs this device out and returns to sign-in, keeping `next` (switching accounts mid-flow). */
export const signOutAndReturn = defineAction(
  z.object({ next: NextFieldSchema }),
  async ({ next }, context): RedirectOnly => {
    const [container, { ctx, session }] = await Promise.all([context.container(), context.actor()]);
    const signedOut = await container.identity.module.auth.signOut.execute(
      { scope: 'local', supabaseSessionId: session?.sessionId ?? null },
      ctx,
    );
    if (!signedOut.ok) return signedOut;
    go(withNext(AUTH_ROUTES.signIn, next));
  },
  { name: 'auth.signOutAndReturn' },
);
