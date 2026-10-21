import { CommonErrors, type UserId } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { IdentityErrors } from '../domain/errors';
import { createIdentityTestWorld, type IdentityTestWorld } from '../infrastructure/testing';

describe('profile and preferences use cases', () => {
  let world: IdentityTestWorld;
  let userId: UserId;

  beforeEach(async () => {
    world = createIdentityTestWorld();
    userId = (await world.signUp('ravi@example.com')).user.id;
    await world.ia.module.registerUser.execute(
      { method: 'password', displayName: 'Ravi', email: 'ravi@example.com' },
      world.ctxFor(userId),
    );
  });

  describe('GetProfileQuery', () => {
    it('returns the caller’s profile', async () => {
      const result = await world.ia.module.getProfile.execute({}, world.ctxFor(userId));
      expect(result.ok && result.value.displayName).toBe('Ravi');
    });

    it('lets a platform admin read another profile but not a regular user', async () => {
      const other = (await world.signUp('other@example.com')).user.id;
      const denied = await world.ia.module.getProfile.execute({ userId }, world.ctxFor(other));
      expect(denied.ok).toBe(false);
      if (!denied.ok) expect(denied.error.code).toBe(CommonErrors.Forbidden.code);
      const allowed = await world.ia.module.getProfile.execute(
        { userId },
        world.ctxFor(other, { isPlatformAdmin: true }),
      );
      expect(allowed.ok && allowed.value.id).toBe(userId);
      const missing = await world.ia.module.getProfile.execute(
        { userId: world.ids.next() },
        world.ctxFor(other, { isPlatformAdmin: true }),
      );
      expect(missing.ok).toBe(false);
      if (!missing.ok) expect(missing.error.code).toBe(IdentityErrors.ProfileNotFound.code);
    });
  });

  describe('UpdateProfileUseCase', () => {
    it('updates name, avatar and consent with the expected version', async () => {
      const before = await world.ia.module.getProfile.execute({}, world.ctxFor(userId));
      if (!before.ok) throw new Error('setup');
      const result = await world.ia.module.updateProfile.execute(
        {
          displayName: 'Ravi Kumar',
          avatarFileId: '00000000-0000-4000-8000-0000000000f1',
          marketingConsent: true,
          expectedVersion: before.value.version,
        },
        world.ctxFor(userId),
      );
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toMatchObject({
        displayName: 'Ravi Kumar',
        avatarFileId: '00000000-0000-4000-8000-0000000000f1',
        marketingConsent: true,
        version: before.value.version + 1,
      });
      const stored = await world.ia.profiles.findById(userId);
      expect(stored.ok && stored.value?.props.consentLog.at(-1)).toMatchObject({
        key: 'marketing',
        granted: true,
        source: 'profile_settings',
      });
    });

    it('returns Conflict on a stale version and validation errors on bad input', async () => {
      const stale = await world.ia.module.updateProfile.execute(
        { displayName: 'X', expectedVersion: 99 },
        world.ctxFor(userId),
      );
      expect(stale.ok).toBe(false);
      if (!stale.ok) expect(stale.error.code).toBe(CommonErrors.Conflict.code);
      const invalid = await world.ia.module.updateProfile.execute(
        { displayName: '', expectedVersion: 1 },
        world.ctxFor(userId),
      );
      expect(invalid.ok).toBe(false);
      if (!invalid.ok) expect(invalid.error.code).toBe(CommonErrors.ValidationFailed.code);
      const unknown = await world.ia.module.updateProfile.execute(
        { displayName: 'X', expectedVersion: 1 },
        world.ctxFor(world.ids.next<'UserId'>()),
      );
      expect(unknown.ok).toBe(false);
      if (!unknown.ok) expect(unknown.error.code).toBe(IdentityErrors.ProfileNotFound.code);
    });
  });

  describe('preferences', () => {
    it('reads defaults and merges partial updates', async () => {
      const defaults = await world.ia.module.getPreferences.execute({}, world.ctxFor(userId));
      expect(defaults).toEqual({
        ok: true,
        value: { locale: 'en-IN', timezone: 'Asia/Kolkata', theme: 'system', reducedMotion: false },
      });
      const updated = await world.ia.module.updatePreferences.execute(
        { locale: 'hi-IN', theme: 'dark', reducedMotion: true },
        world.ctxFor(userId),
      );
      expect(updated).toEqual({
        ok: true,
        value: { locale: 'hi-IN', timezone: 'Asia/Kolkata', theme: 'dark', reducedMotion: true },
      });
      const again = await world.ia.module.updatePreferences.execute(
        { timezone: 'Europe/London' },
        world.ctxFor(userId),
      );
      expect(again.ok && again.value).toMatchObject({ locale: 'hi-IN', timezone: 'Europe/London' });
      const profile = await world.ia.module.getProfile.execute({}, world.ctxFor(userId));
      expect(profile.ok && profile.value.preferences.theme).toBe('dark');
    });

    it('rejects unsupported values and anonymous callers', async () => {
      const locale = await world.ia.module.updatePreferences.execute(
        { locale: 'fr-FR' as never },
        world.ctxFor(userId),
      );
      expect(locale.ok).toBe(false);
      if (!locale.ok) expect(locale.error.code).toBe(CommonErrors.ValidationFailed.code);
      const tz = await world.ia.module.updatePreferences.execute(
        { timezone: 'Nowhere/Land' },
        world.ctxFor(userId),
      );
      expect(tz.ok).toBe(false);
      if (!tz.ok) expect(tz.error.code).toBe(IdentityErrors.InvalidTimezone.code);
      const anon = await world.ia.module.getPreferences.execute({}, world.ctxFor(null));
      expect(anon.ok).toBe(false);
      const unknown = await world.ia.module.updatePreferences.execute(
        { theme: 'light' },
        world.ctxFor(world.ids.next<'UserId'>()),
      );
      expect(unknown.ok).toBe(false);
      if (!unknown.ok) expect(unknown.error.code).toBe(IdentityErrors.ProfileNotFound.code);
    });
  });

  describe('IsPlatformAdminQuery', () => {
    it('answers for self, and for others only when the caller is an admin', async () => {
      expect(await world.ia.module.isPlatformAdmin.execute({}, world.ctxFor(userId))).toEqual({
        ok: true,
        value: false,
      });
      world.ia.platformAdmins.grant(userId);
      expect(await world.ia.module.isPlatformAdmin.execute({}, world.ctxFor(userId))).toEqual({
        ok: true,
        value: true,
      });
      const other = world.ids.next<'UserId'>();
      const denied = await world.ia.module.isPlatformAdmin.execute({ userId }, world.ctxFor(other));
      expect(denied.ok).toBe(false);
      const allowed = await world.ia.module.isPlatformAdmin.execute(
        { userId: other },
        world.ctxFor(userId, { isPlatformAdmin: true }),
      );
      expect(allowed).toEqual({ ok: true, value: false });
      world.ia.platformAdmins.revoke(userId);
      expect(await world.ia.module.isPlatformAdmin.execute({}, world.ctxFor(userId))).toEqual({
        ok: true,
        value: false,
      });
    });
  });
});
