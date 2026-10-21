import { createActorContext } from '@pravah/kernel';
import { createTestHarness } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  InMemorySessionStorage,
  MODULE_NAME,
  buildActorContext,
  createInMemoryIdentityAccess,
  requireVerifiedContact,
} from './index';

describe('identity-access public API', () => {
  it('exposes its name', () => {
    expect(MODULE_NAME).toBe('identity-access');
  });

  it('runs the whole sign-up → register → login → export journey on the in-memory module', async () => {
    const harness = createTestHarness();
    const ia = createInMemoryIdentityAccess({ clock: harness.clock, publisher: harness.bus });
    const anon = createActorContext({ clock: harness.clock, logger: harness.logger });

    const signedUp = await ia.module.auth.signUpWithPassword.execute(
      { credentials: { email: 'owner@example.com', password: 'correct-horse-battery' } },
      anon,
    );
    if (!signedUp.ok || signedUp.value.session === null) throw new Error('sign-up failed');
    const session = await ia.auth.getSession();
    if (!session.ok || session.value === null) throw new Error('no session');

    const ctx = buildActorContext(session.value, null, {
      clock: harness.clock,
      logger: harness.logger,
      isPlatformAdmin: false,
    });
    const registered = await ia.module.registerUser.execute(
      { method: 'password', email: 'owner@example.com', displayName: 'Owner' },
      ctx,
    );
    expect(registered.ok && registered.value.created).toBe(true);

    const login = await ia.module.recordLogin.execute(
      { supabaseSessionId: session.value.sessionId, platform: 'web', deviceLabel: 'Chrome' },
      ctx,
    );
    expect(login.ok && login.value.isNewDevice).toBe(true);
    expect(harness.bus.published.map((e) => e.name)).toEqual([
      'UserRegistered',
      'NewLoginDetected',
    ]);

    const profile = await ia.profiles.findById(session.value.user.id);
    if (!profile.ok || profile.value === null) throw new Error('no profile');
    expect(requireVerifiedContact(profile.value)).toEqual({
      ok: true,
      value: { email: 'owner@example.com', phone: null },
    });

    const exportJob = await ia.module.requestDataExport.execute({}, ctx);
    if (!exportJob.ok) throw new Error('export request failed');
    const worker = createActorContext({
      permissions: '*',
      clock: harness.clock,
      logger: harness.logger,
    });
    const processed = await ia.module.processDataExportJob.execute(
      { jobId: exportJob.value.id },
      worker,
    );
    expect(processed.ok && processed.value.status).toBe('done');
  });

  it('ships a session storage adapter shaped like the supabase-js storage option', async () => {
    const storage = new InMemorySessionStorage();
    await storage.setItem('sb-session', '{"access_token":"x"}');
    expect(await storage.getItem('sb-session')).toBe('{"access_token":"x"}');
    expect(storage.keys()).toEqual(['sb-session']);
    await storage.removeItem('sb-session');
    expect(await storage.getItem('sb-session')).toBeNull();
  });
});
