import { CommonErrors, type UserId } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { IdentityErrors } from '../domain/errors';
import { DELETION_GRACE_DAYS } from '../domain/profile-lifecycle';
import { createIdentityTestWorld, type IdentityTestWorld } from '../infrastructure/testing';

const DAY = 86_400_000;

describe('account deletion', () => {
  let world: IdentityTestWorld;
  let userId: UserId;

  beforeEach(async () => {
    world = createIdentityTestWorld();
    userId = (await world.signUp('ravi@example.com')).user.id;
    await world.ia.module.registerUser.execute(
      { method: 'password', displayName: 'Ravi', email: 'ravi@example.com' },
      world.ctxFor(userId),
    );
    await world.ia.module.recordLogin.execute(
      { supabaseSessionId: 'sess-1', platform: 'web', deviceLabel: 'Laptop' },
      world.ctxFor(userId),
    );
  });

  it('schedules deletion with a 30-day grace period and records consent', async () => {
    const result = await world.ia.module.requestAccountDeletion.execute(
      { source: 'account_settings' },
      world.ctxFor(userId),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.profile.status).toBe('deletion_scheduled');
    expect(result.value.scheduledFor).toBe('2026-05-01T09:00:00.000Z');
    const stored = await world.ia.profiles.findById(userId);
    expect(stored.ok && stored.value?.props.consentLog.at(-1)).toMatchObject({
      key: 'account_deletion',
      granted: true,
      source: 'account_settings',
    });
    const twice = await world.ia.module.requestAccountDeletion.execute({}, world.ctxFor(userId));
    expect(twice.ok).toBe(false);
    if (!twice.ok) expect(twice.error.code).toBe(CommonErrors.InvalidStateTransition.code);
  });

  it('cancels a scheduled deletion and refuses to cancel when nothing is scheduled', async () => {
    const nothing = await world.ia.module.cancelAccountDeletion.execute({}, world.ctxFor(userId));
    expect(nothing.ok).toBe(false);
    await world.ia.module.requestAccountDeletion.execute({}, world.ctxFor(userId));
    const cancelled = await world.ia.module.cancelAccountDeletion.execute(
      { source: 'support' },
      world.ctxFor(userId),
    );
    expect(cancelled.ok && cancelled.value.profile.status).toBe('active');
    expect(cancelled.ok && cancelled.value.scheduledFor).toBeNull();
    const unknown = await world.ia.module.cancelAccountDeletion.execute(
      {},
      world.ctxFor(world.ids.next<'UserId'>()),
    );
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error.code).toBe(IdentityErrors.ProfileNotFound.code);
  });

  it('finalises only profiles whose grace period has ended', async () => {
    await world.ia.module.requestAccountDeletion.execute({}, world.ctxFor(userId));
    const early = await world.ia.module.finalizeAccountDeletions.execute({}, world.serviceCtx());
    expect(early).toEqual({ ok: true, value: { finalized: [], failed: [] } });

    world.harness.clock.advance(DELETION_GRACE_DAYS * DAY);
    const due = await world.ia.module.finalizeAccountDeletions.execute({}, world.serviceCtx());
    expect(due).toEqual({ ok: true, value: { finalized: [userId], failed: [] } });

    const profile = await world.ia.profiles.findById(userId);
    expect(profile.ok && profile.value?.status).toBe('deleted');
    expect(profile.ok && profile.value?.props.email).toBeNull();
    expect(profile.ok && profile.value?.props.displayName).toBe('Deleted user');
    expect(world.ia.authAdmin.deletedUserIds).toEqual([userId]);
    expect(world.ia.auth.userById(userId)).not.toBeNull();
    expect(await world.ia.auth.getSession()).toEqual({ ok: true, value: null });
    const sessions = await world.ia.sessions.listForUser(userId, { includeRevoked: true });
    expect(sessions.ok && sessions.value.every((s) => !s.isActive)).toBe(true);

    const again = await world.ia.module.finalizeAccountDeletions.execute({}, world.serviceCtx());
    expect(again).toEqual({ ok: true, value: { finalized: [], failed: [] } });
  });

  it('is a service-role job and validates its input', async () => {
    const denied = await world.ia.module.finalizeAccountDeletions.execute({}, world.ctxFor(userId));
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe(CommonErrors.Forbidden.code);
    const invalid = await world.ia.module.finalizeAccountDeletions.execute(
      { limit: 0 },
      world.serviceCtx(),
    );
    expect(invalid.ok).toBe(false);
  });

  it('refuses sign-in related edits once deleted', async () => {
    await world.ia.module.requestAccountDeletion.execute({}, world.ctxFor(userId));
    world.harness.clock.advance(DELETION_GRACE_DAYS * DAY);
    await world.ia.module.finalizeAccountDeletions.execute({}, world.serviceCtx());
    const edit = await world.ia.module.updateProfile.execute(
      { displayName: 'Back', expectedVersion: 4 },
      world.ctxFor(userId),
    );
    expect(edit.ok).toBe(false);
    if (!edit.ok) expect(edit.error.code).toBe(IdentityErrors.AccountDeleted.code);
  });
});
