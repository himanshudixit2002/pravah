import { CommonErrors, type UserId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type SessionRegistry } from '../../domain/ports';

export interface SessionRegistryHarness {
  readonly registry: SessionRegistry;
  readonly userA: UserId;
  readonly userB: UserId;
}

const login = (userId: UserId, supabaseSessionId: string, deviceLabel: string | null) => ({
  userId,
  supabaseSessionId,
  deviceLabel,
  platform: 'web' as const,
  userAgent: 'Mozilla/5.0',
  ipAddress: '203.0.113.9',
});

/** Shared behaviour of the in-memory registry and `SupabaseSessionRegistry` (via `identity_record_login`). */
export const sessionRegistryContract: ContractSuite<SessionRegistryHarness> = (factory) => {
  it('records a first login as a new device and a repeat of the same session as a touch', async () => {
    const h = await factory();
    const first = await h.registry.recordLogin(login(h.userA, 'sess-1', 'Chrome on Mac'));
    expect(first.ok && first.value.isNewDevice).toBe(true);
    const again = await h.registry.recordLogin(login(h.userA, 'sess-1', 'Chrome on Mac'));
    expect(again.ok && again.value.isNewDevice).toBe(false);
    if (first.ok && again.ok) expect(again.value.session.id).toBe(first.value.session.id);
  });

  it('treats a known device label as familiar and an unknown one as new', async () => {
    const h = await factory();
    await h.registry.recordLogin(login(h.userA, 'sess-1', 'Chrome on Mac'));
    const sameLabel = await h.registry.recordLogin(login(h.userA, 'sess-2', 'chrome on mac'));
    expect(sameLabel.ok && sameLabel.value.isNewDevice).toBe(false);
    const other = await h.registry.recordLogin(login(h.userA, 'sess-3', 'Safari on iPhone'));
    expect(other.ok && other.value.isNewDevice).toBe(true);
  });

  it('lists only the owner’s active sessions unless revoked ones are requested', async () => {
    const h = await factory();
    const a = await h.registry.recordLogin(login(h.userA, 'sess-a', 'A'));
    await h.registry.recordLogin(login(h.userB, 'sess-b', 'B'));
    if (!a.ok) throw new Error('setup');
    await h.registry.revoke(a.value.session.id, h.userA);
    const active = await h.registry.listForUser(h.userA, { includeRevoked: false });
    expect(active.ok && active.value.length).toBe(0);
    const all = await h.registry.listForUser(h.userA, { includeRevoked: true });
    expect(all.ok && all.value.map((s) => s.props.supabaseSessionId)).toEqual(['sess-a']);
  });

  it('revokes once and reports the second attempt as an invalid transition', async () => {
    const h = await factory();
    const a = await h.registry.recordLogin(login(h.userA, 'sess-a', 'A'));
    if (!a.ok) throw new Error('setup');
    const revoked = await h.registry.revoke(a.value.session.id, h.userA);
    expect(revoked.ok && revoked.value.status).toBe('revoked');
    const twice = await h.registry.revoke(a.value.session.id, h.userA);
    expect(twice.ok).toBe(false);
    if (!twice.ok) expect(twice.error.code).toBe(CommonErrors.InvalidStateTransition.code);
  });

  it('hides another user’s session from lookups and revocation', async () => {
    const h = await factory();
    const b = await h.registry.recordLogin(login(h.userB, 'sess-b', 'B'));
    if (!b.ok) throw new Error('setup');
    const found = await h.registry.findById(b.value.session.id, h.userA);
    expect(found).toEqual({ ok: true, value: null });
    const revoked = await h.registry.revoke(b.value.session.id, h.userA);
    expect(revoked.ok).toBe(false);
  });

  it('revokes every other session but the one to keep', async () => {
    const h = await factory();
    await h.registry.recordLogin(login(h.userA, 'keep', 'A'));
    await h.registry.recordLogin(login(h.userA, 'other-1', 'B'));
    await h.registry.recordLogin(login(h.userA, 'other-2', 'C'));
    const count = await h.registry.revokeOthers(h.userA, 'keep');
    expect(count).toEqual({ ok: true, value: 2 });
    const active = await h.registry.listForUser(h.userA, { includeRevoked: false });
    expect(active.ok && active.value.map((s) => s.props.supabaseSessionId)).toEqual(['keep']);
    const kept = await h.registry.findBySupabaseSessionId(h.userA, 'keep');
    expect(kept.ok && kept.value?.isActive).toBe(true);
  });
};
