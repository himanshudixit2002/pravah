import { createInMemoryIdentityAccess } from '@pravah/identity-access';
import {
  CommonErrors,
  FixedClock,
  MemoryLogger,
  createActorContext,
  err,
  ok,
} from '@pravah/kernel';
import { createOrganizationsTestKit } from '@pravah/organizations';
import { describe, expect, it, vi } from 'vitest';
import { type PasswordRecovery } from '../lib/password-recovery';
import {
  acceptInviteFlow,
  confirmTotpEnrollmentFlow,
  requestPasswordResetFlow,
  startTotpEnrollmentFlow,
  updatePasswordFlow,
  verifyTwoFactorFlow,
} from './account-flows';
import { signedInContext } from './complete-sign-in';

async function signedInIdentity() {
  const clock = new FixedClock('2026-10-26T10:00:00.000Z');
  const identity = createInMemoryIdentityAccess({ clock });
  const user = identity.auth.seedUser({ email: 'asha@example.com', password: 'chai-and-biscuits' });
  await identity.auth.signInWithPassword({
    email: 'asha@example.com',
    password: 'chai-and-biscuits',
  });
  const base = createActorContext({ clock, logger: new MemoryLogger() });
  return { identity, ctx: signedInContext(base, user.id) };
}

describe('two-factor flows', () => {
  it('enrols an authenticator and then answers the challenge with it', async () => {
    const { identity, ctx } = await signedInIdentity();
    const enrollment = await startTotpEnrollmentFlow(identity.module, ctx, 'Pravah on the web');
    if (!enrollment.ok) throw new Error(enrollment.error.code);
    expect(enrollment.value.uri).toMatch(/^otpauth:\/\/totp\//);

    const wrong = await confirmTotpEnrollmentFlow(identity.module, ctx, {
      factorId: enrollment.value.factorId,
      code: '000000',
    });
    expect(wrong.ok ? null : wrong.error.code).toBe('IDENTITY_MFA_CODE_INVALID');
    const confirmed = await confirmTotpEnrollmentFlow(identity.module, ctx, {
      factorId: enrollment.value.factorId,
      code: '123456',
    });
    expect(confirmed).toEqual({ ok: true, value: { factorId: enrollment.value.factorId } });

    const challenge = await verifyTwoFactorFlow(identity.module, ctx, {
      code: '123456',
      next: '/app/chai-point',
    });
    expect(challenge).toEqual({ ok: true, value: { redirectTo: '/app/chai-point' } });
  });

  it('rejects a wrong challenge code', async () => {
    const { identity, ctx } = await signedInIdentity();
    const enrollment = await startTotpEnrollmentFlow(identity.module, ctx, 'Phone');
    if (!enrollment.ok) throw new Error(enrollment.error.code);
    await confirmTotpEnrollmentFlow(identity.module, ctx, {
      factorId: enrollment.value.factorId,
      code: '123456',
    });
    const result = await verifyTwoFactorFlow(identity.module, ctx, { code: '111111', next: null });
    expect(result.ok ? null : result.error.code).toBe('IDENTITY_MFA_CODE_INVALID');
  });

  it('lets an account without a verified factor straight through to a safe destination', async () => {
    const { identity, ctx } = await signedInIdentity();
    const result = await verifyTwoFactorFlow(identity.module, ctx, {
      code: '123456',
      next: 'https://evil.example',
    });
    expect(result).toEqual({ ok: true, value: { redirectTo: '/account' } });
  });
});

describe('password recovery flows', () => {
  function recovery(overrides: Partial<PasswordRecovery> = {}): PasswordRecovery {
    return {
      sendResetLink: vi.fn(async () => ok()),
      updatePassword: vi.fn(async () => ok()),
      ...overrides,
    };
  }

  it('sends a link that returns to the reset screen through the callback', async () => {
    const port = recovery();
    const result = await requestPasswordResetFlow(port, {
      email: 'asha@example.com',
      appUrl: 'http://localhost:3000',
    });
    expect(result.ok).toBe(true);
    expect(port.sendResetLink).toHaveBeenCalledWith({
      email: 'asha@example.com',
      redirectTo: 'http://localhost:3000/auth/callback?next=%2Freset-password',
    });
  });

  it('updates the password only for a signed-in (recovery) session', async () => {
    const clock = new FixedClock();
    const anonymous = createActorContext({ clock, logger: new MemoryLogger() });
    const port = recovery();
    const refused = await updatePasswordFlow(port, anonymous, 'n3w-passw0rd');
    expect(refused.ok ? null : refused.error.code).toBe('UNAUTHENTICATED');
    expect(port.updatePassword).not.toHaveBeenCalled();

    const signedIn = signedInContext(anonymous, '00000000-0000-4000-8000-00000000abcd');
    expect(await updatePasswordFlow(port, signedIn, 'n3w-passw0rd')).toEqual({
      ok: true,
      value: { redirectTo: '/account' },
    });
  });

  it('passes provider failures through', async () => {
    const clock = new FixedClock();
    const ctx = signedInContext(
      createActorContext({ clock, logger: new MemoryLogger() }),
      '00000000-0000-4000-8000-00000000abcd',
    );
    const failing = recovery({
      updatePassword: async () => err(CommonErrors.ValidationFailed({ reason: 'weak_password' })),
    });
    const result = await updatePasswordFlow(failing, ctx, 'password1');
    expect(result.ok ? null : result.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('acceptInviteFlow', () => {
  it('joins the organization and opens its dashboard', async () => {
    const kit = createOrganizationsTestKit();
    const org = await kit.seedOrganization('chai-point');
    const roles = await kit.module.queries.listRoles.execute(org.ownerCtx);
    const cashier = roles.ok ? roles.value.find((role) => role.key === 'cashier') : undefined;
    if (!cashier) throw new Error('expected the cashier role');
    const invitee = kit.newUser({ email: 'ravi@example.com' });
    const invited = await kit.module.useCases.inviteMember.execute(
      { email: 'ravi@example.com', roleId: cashier.id },
      org.ownerCtx,
    );
    expect(invited.ok).toBe(true);
    const [event] = kit.bus.ofName('MemberInvited');
    if (!event) throw new Error('expected MemberInvited');

    const result = await acceptInviteFlow(
      kit.module,
      kit.userContext(invitee),
      event.payload.token,
    );
    expect(result).toEqual({ ok: true, value: { redirectTo: '/app/chai-point' } });
  });

  it('refuses an invite addressed to someone else', async () => {
    const kit = createOrganizationsTestKit();
    const org = await kit.seedOrganization('chai-point');
    const roles = await kit.module.queries.listRoles.execute(org.ownerCtx);
    const cashier = roles.ok ? roles.value.find((role) => role.key === 'cashier') : undefined;
    if (!cashier) throw new Error('expected the cashier role');
    await kit.module.useCases.inviteMember.execute(
      { email: 'ravi@example.com', roleId: cashier.id },
      org.ownerCtx,
    );
    const [event] = kit.bus.ofName('MemberInvited');
    if (!event) throw new Error('expected MemberInvited');
    const stranger = kit.newUser({ email: 'meera@example.com' });
    const result = await acceptInviteFlow(
      kit.module,
      kit.userContext(stranger),
      event.payload.token,
    );
    expect(result.ok ? null : result.error.code).toBe('INVITE_NOT_FOR_USER');
  });
});
