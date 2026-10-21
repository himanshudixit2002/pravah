import { CommonErrors, type UserId } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { IdentityErrors } from '../domain/errors';
import { createIdentityTestWorld, type IdentityTestWorld } from '../infrastructure/testing';

const DAY = 86_400_000;

describe('session use cases', () => {
  let world: IdentityTestWorld;
  let userId: UserId;

  beforeEach(async () => {
    world = createIdentityTestWorld();
    userId = (await world.signUp('ravi@example.com')).user.id;
  });

  const login = (
    supabaseSessionId: string,
    deviceLabel: string | null,
    platform = 'web' as const,
  ) =>
    world.ia.module.recordLogin.execute(
      { supabaseSessionId, deviceLabel, platform, userAgent: 'UA', ipAddress: '203.0.113.9' },
      world.ctxFor(userId),
    );

  describe('RecordLoginUseCase', () => {
    it('records a first login as a new device and publishes NewLoginDetected', async () => {
      const result = await login('sess-1', 'Chrome on Mac');
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.isNewDevice).toBe(true);
      expect(result.value.session).toMatchObject({
        deviceLabel: 'Chrome on Mac',
        platform: 'web',
        status: 'active',
        isCurrent: true,
      });
      const events = world.harness.bus.ofName('NewLoginDetected');
      expect(events).toHaveLength(1);
      expect(events[0]?.payload).toEqual({
        userId,
        sessionId: result.value.session.id,
        deviceLabel: 'Chrome on Mac',
        ipAddress: '203.0.113.9',
        at: '2026-04-01T09:00:00.000Z',
      });
    });

    it('touches a known session without a second event', async () => {
      const first = await login('sess-1', 'Chrome on Mac');
      world.harness.clock.advance(DAY);
      const again = await login('sess-1', 'Chrome on Mac');
      expect(again.ok && again.value.isNewDevice).toBe(false);
      expect(again.ok && first.ok && again.value.session.id === first.value.session.id).toBe(true);
      expect(again.ok && again.value.session.lastSeenAt).toBe('2026-04-02T09:00:00.000Z');
      expect(world.harness.bus.ofName('NewLoginDetected')).toHaveLength(1);
    });

    it('alerts for an unseen label and stays quiet for a familiar one', async () => {
      await login('sess-1', 'Chrome on Mac');
      const familiar = await login('sess-2', 'chrome on mac');
      expect(familiar.ok && familiar.value.isNewDevice).toBe(false);
      const strange = await login('sess-3', 'Safari on iPhone');
      expect(strange.ok && strange.value.isNewDevice).toBe(true);
      expect(world.harness.bus.ofName('NewLoginDetected')).toHaveLength(2);
    });

    it('rejects an unknown platform and anonymous callers', async () => {
      const bad = await world.ia.module.recordLogin.execute(
        { supabaseSessionId: 's', platform: 'windows' as never },
        world.ctxFor(userId),
      );
      expect(bad.ok).toBe(false);
      if (!bad.ok) expect(bad.error.code).toBe(CommonErrors.ValidationFailed.code);
      const anon = await world.ia.module.recordLogin.execute(
        { supabaseSessionId: 's', platform: 'web' },
        world.ctxFor(null),
      );
      expect(anon.ok).toBe(false);
      if (!anon.ok) expect(anon.error.code).toBe(CommonErrors.Unauthenticated.code);
    });
  });

  describe('ListSessionsUseCase', () => {
    it('lists active sessions newest first and marks the current one', async () => {
      await login('sess-1', 'Old laptop');
      world.harness.clock.advance(DAY);
      await login('sess-2', 'Phone');
      const list = await world.ia.module.listSessions.execute(
        { currentSupabaseSessionId: 'sess-2' },
        world.ctxFor(userId),
      );
      expect(list.ok).toBe(true);
      if (!list.ok) return;
      expect(list.value.map((s) => [s.deviceLabel, s.isCurrent])).toEqual([
        ['Phone', true],
        ['Old laptop', false],
      ]);
    });

    it('includes revoked sessions only when asked', async () => {
      const first = await login('sess-1', 'Old laptop');
      if (!first.ok) throw new Error('setup');
      await world.ia.module.revokeSession.execute(
        { sessionId: first.value.session.id },
        world.ctxFor(userId),
      );
      const active = await world.ia.module.listSessions.execute({}, world.ctxFor(userId));
      expect(active.ok && active.value).toEqual([]);
      const all = await world.ia.module.listSessions.execute(
        { includeRevoked: true },
        world.ctxFor(userId),
      );
      expect(all.ok && all.value.map((s) => s.status)).toEqual(['revoked']);
    });
  });

  describe('RevokeSessionUseCase', () => {
    it('revokes the caller’s session and refuses a repeat', async () => {
      const first = await login('sess-1', 'Old laptop');
      if (!first.ok) throw new Error('setup');
      const revoked = await world.ia.module.revokeSession.execute(
        { sessionId: first.value.session.id },
        world.ctxFor(userId),
      );
      expect(revoked.ok && revoked.value.status).toBe('revoked');
      const again = await world.ia.module.revokeSession.execute(
        { sessionId: first.value.session.id },
        world.ctxFor(userId),
      );
      expect(again.ok).toBe(false);
      if (!again.ok) expect(again.error.code).toBe(CommonErrors.InvalidStateTransition.code);
    });

    it('reports someone else’s session as not found', async () => {
      const first = await login('sess-1', 'Old laptop');
      if (!first.ok) throw new Error('setup');
      const other = (await world.signUp('other@example.com')).user.id;
      const result = await world.ia.module.revokeSession.execute(
        { sessionId: first.value.session.id },
        world.ctxFor(other),
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe(IdentityErrors.SessionNotFound.code);
      const invalid = await world.ia.module.revokeSession.execute(
        { sessionId: 'not-a-uuid' },
        world.ctxFor(userId),
      );
      expect(invalid.ok).toBe(false);
    });
  });

  describe('RevokeOtherSessionsUseCase', () => {
    it('signs out other devices at the provider and in the registry', async () => {
      await login('keep', 'A');
      await login('other-1', 'B');
      await login('other-2', 'C');
      const result = await world.ia.module.revokeOtherSessions.execute(
        { currentSupabaseSessionId: 'keep' },
        world.ctxFor(userId),
      );
      expect(result).toEqual({ ok: true, value: { revokedCount: 2 } });
      const active = await world.ia.module.listSessions.execute({}, world.ctxFor(userId));
      expect(active.ok && active.value.map((s) => s.deviceLabel)).toEqual(['A']);
      const session = await world.ia.auth.getSession();
      expect(session.ok && session.value?.user.id).toBe(userId);
    });
  });

  describe('SignOutUseCase', () => {
    it('revokes this device’s row on a local sign-out', async () => {
      await login('sess-1', 'A');
      const result = await world.ia.module.auth.signOut.execute(
        { scope: 'local', supabaseSessionId: 'sess-1' },
        world.ctxFor(userId),
      );
      expect(result.ok).toBe(true);
      expect(await world.ia.auth.getSession()).toEqual({ ok: true, value: null });
      const all = await world.ia.module.listSessions.execute(
        { includeRevoked: true },
        world.ctxFor(userId),
      );
      expect(all.ok && all.value.map((s) => s.status)).toEqual(['revoked']);
    });

    it('revokes every row on a global sign-out and tolerates anonymous callers', async () => {
      await login('sess-1', 'A');
      await login('sess-2', 'B');
      const result = await world.ia.module.auth.signOut.execute(
        { scope: 'global' },
        world.ctxFor(userId),
      );
      expect(result.ok).toBe(true);
      const active = await world.ia.module.listSessions.execute({}, world.ctxFor(userId));
      expect(active.ok && active.value).toEqual([]);
      const anon = await world.ia.module.auth.signOut.execute({}, world.ctxFor(null));
      expect(anon.ok).toBe(true);
    });
  });
});
