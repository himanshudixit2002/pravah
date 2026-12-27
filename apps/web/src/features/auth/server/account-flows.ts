import 'server-only';
import { type IdentityAccessModule, type TotpEnrollmentDto } from '@pravah/identity-access';
import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type OrganizationsModule } from '@pravah/organizations';
import { DEFAULT_SIGNED_IN_PATH, ROUTES } from '@/lib/routing/paths';
import { dashboardBase } from '@/navigation/dashboard';
import { buildCallbackUrl } from '../lib/callback-url';
import { AUTH_ROUTES, safeNext } from '../lib/destinations';
import { type PasswordRecovery } from '../lib/password-recovery';
import { type Redirect } from './flows';

/**
 * Flows that act on an account rather than open a session: the two-factor challenge, TOTP
 * enrolment, password recovery and invitations. Each takes its modules explicitly so tests run
 * them on in-memory adapters.
 */

/** Answers the TOTP challenge with the account's verified authenticator (aal1 → aal2). */
export async function verifyTwoFactorFlow(
  identity: IdentityAccessModule,
  ctx: ActorContext,
  input: { readonly code: string; readonly next: string | null },
): AsyncResult<Redirect> {
  const destination = safeNext(input.next) ?? DEFAULT_SIGNED_IN_PATH;
  const factors = await identity.auth.listMfaFactors.execute({}, ctx);
  if (!factors.ok) return factors;
  const factor = factors.value.find((f) => f.type === 'totp' && f.status === 'verified');
  // Nothing to challenge (the factor was removed meanwhile): the session is complete as it is.
  if (!factor) return ok({ redirectTo: destination });
  const verified = await identity.auth.verifyTotp.execute(
    { factorId: factor.id, code: input.code },
    ctx,
  );
  if (!verified.ok) return verified;
  return ok({ redirectTo: destination });
}

/** Starts enrolment: the QR code and secret go straight to the screen, never to logs. */
export function startTotpEnrollmentFlow(
  identity: IdentityAccessModule,
  ctx: ActorContext,
  friendlyName: string,
): AsyncResult<TotpEnrollmentDto> {
  return identity.auth.enrollTotp.execute({ friendlyName }, ctx);
}

/** Confirms enrolment with the first code from the authenticator app. */
export async function confirmTotpEnrollmentFlow(
  identity: IdentityAccessModule,
  ctx: ActorContext,
  input: { readonly factorId: string; readonly code: string },
): AsyncResult<{ readonly factorId: string }> {
  const verified = await identity.auth.verifyTotp.execute(input, ctx);
  if (!verified.ok) return verified;
  return ok({ factorId: input.factorId });
}

/** E-mails the reset link; the link opens a recovery session on `/reset-password`. */
export function requestPasswordResetFlow(
  recovery: PasswordRecovery,
  input: { readonly email: string; readonly appUrl: string },
): AsyncResult<void> {
  return recovery.sendResetLink({
    email: input.email,
    redirectTo: buildCallbackUrl(input.appUrl, { next: AUTH_ROUTES.resetPassword }),
  });
}

/** Sets the new password on the signed-in (recovery) session. */
export async function updatePasswordFlow(
  recovery: PasswordRecovery,
  ctx: ActorContext,
  password: string,
): AsyncResult<Redirect> {
  const actor = requireActor(ctx);
  if (!actor.ok) return actor;
  const updated = await recovery.updatePassword(password);
  if (!updated.ok) return updated;
  return ok({ redirectTo: DEFAULT_SIGNED_IN_PATH });
}

/** Joins the organization the invite is for, then opens its dashboard. */
export async function acceptInviteFlow(
  organizations: OrganizationsModule,
  ctx: ActorContext,
  token: string,
): AsyncResult<Redirect> {
  const accepted = await organizations.useCases.acceptInvite.execute({ token }, ctx);
  if (!accepted.ok) return accepted;
  const mine = await organizations.queries.listMyOrganizations.execute(ctx);
  const joined = mine.ok
    ? mine.value.find((org) => org.organizationId === accepted.value.organizationId)
    : undefined;
  return ok({ redirectTo: joined ? dashboardBase(joined.slug) : ROUTES.dashboardPicker });
}
