import { CommonErrors, type UserId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type UserProfileRepository } from '../../domain/ports';
import { DEFAULT_PREFERENCES } from '../../domain/preferences';
import { type UserProfile } from '../../domain/user-profile';

export interface UserProfileRepositoryHarness {
  readonly repository: UserProfileRepository;
  /** A user whose auth row exists but who has not registered yet. */
  readonly userId: UserId;
  readonly now: () => Date;
}

const registration = (userId: UserId) => ({
  userId,
  displayName: 'Ravi Kumar',
  method: 'password' as const,
  email: 'ravi@example.com',
  phone: null,
  preferences: DEFAULT_PREFERENCES,
});

/** Shared behaviour of the in-memory repository and `SupabaseUserProfileRepository`. */
export const userProfileRepositoryContract: ContractSuite<UserProfileRepositoryHarness> = (
  factory,
) => {
  it('registers once: the second call returns the same profile without creating', async () => {
    const h = await factory();
    const first = await h.repository.register(registration(h.userId));
    expect(first.ok && first.value.created).toBe(true);
    expect(first.ok && first.value.profile.isRegistered).toBe(true);
    const second = await h.repository.register({ ...registration(h.userId), displayName: 'Other' });
    expect(second.ok && second.value.created).toBe(false);
    expect(second.ok && second.value.profile.props.displayName).toBe('Ravi Kumar');
  });

  it('saves editable fields with optimistic concurrency', async () => {
    const h = await factory();
    const registered = await h.repository.register(registration(h.userId));
    if (!registered.ok) throw new Error('setup');
    const renamed = registered.value.profile.rename('Ravi K', h.now());
    if (!renamed.ok) throw new Error('setup');
    const saved = await h.repository.save(renamed.value);
    expect(saved.ok && saved.value.props.displayName).toBe('Ravi K');
    expect(saved.ok && saved.value.props.version).toBe(registered.value.profile.props.version + 1);
    const stale = await h.repository.save(renamed.value);
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error.code).toBe(CommonErrors.Conflict.code);
  });

  it('schedules and cancels deletion through the lifecycle methods', async () => {
    const h = await factory();
    const registered = await h.repository.register(registration(h.userId));
    if (!registered.ok) throw new Error('setup');
    const requested = registered.value.profile.requestDeletion(h.now());
    if (!requested.ok) throw new Error('setup');
    const scheduled = await h.repository.scheduleDeletion(requested.value);
    expect(scheduled.ok && scheduled.value.status).toBe('deletion_scheduled');
    const reloaded = await h.repository.findById(h.userId);
    if (!reloaded.ok || reloaded.value === null) throw new Error('setup');
    expect(reloaded.value.status).toBe('deletion_scheduled');
    const cancelled = reloaded.value.cancelDeletion(h.now());
    if (!cancelled.ok) throw new Error('setup');
    const active = await h.repository.cancelDeletion(cancelled.value);
    expect(active.ok && active.value.status).toBe('active');
  });

  it('answers null for an unknown user', async () => {
    const h = await factory();
    const missing = await h.repository.findById('00000000-0000-4000-8000-00000000dead' as UserId);
    expect(missing).toEqual({ ok: true, value: null });
  });

  it('keeps a saved profile readable with the same values', async () => {
    const h = await factory();
    const registered = await h.repository.register(registration(h.userId));
    if (!registered.ok) throw new Error('setup');
    const consented = registered.value.profile.setMarketingConsent(true, h.now(), 'test');
    if (!consented.ok) throw new Error('setup');
    await h.repository.save(consented.value);
    const reloaded = await h.repository.findById(h.userId);
    const profile: UserProfile | null = reloaded.ok ? reloaded.value : null;
    expect(profile?.props.marketingConsent).toBe(true);
    expect(profile?.props.consentLog.at(-1)?.source).toBe('test');
  });
};
