import { CommonErrors, type UserId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { IdentityErrors } from './errors';
import { DEFAULT_PREFERENCES } from './preferences';
import {
  DELETION_GRACE_DAYS,
  PROFILE_TRANSITIONS,
  canTransitionProfile,
  deletionScheduledFor,
  transitionProfile,
} from './profile-lifecycle';
import { UserProfile, defaultDisplayName, validateDisplayName } from './user-profile';
import { requireVerifiedContact } from './verified-contact';

const USER = 'aaaaaaaa-0000-4000-8000-000000000001' as UserId;
const NOW = new Date('2026-04-01T09:00:00.000Z');
const LATER = new Date('2026-04-02T09:00:00.000Z');

function profile(overrides: Partial<Parameters<typeof UserProfile.create>[0]> = {}): UserProfile {
  const created = UserProfile.create({ id: USER, displayName: 'Ravi', now: NOW, ...overrides });
  if (!created.ok) throw new Error(created.error.toString());
  return created.value;
}

describe('validateDisplayName', () => {
  it('trims and collapses whitespace', () => {
    expect(validateDisplayName('  Ravi   Kumar ')).toEqual({ ok: true, value: 'Ravi Kumar' });
  });

  it('rejects empty and overlong names', () => {
    expect(validateDisplayName('   ').ok).toBe(false);
    expect(validateDisplayName('x'.repeat(81)).ok).toBe(false);
    expect(validateDisplayName('x'.repeat(80)).ok).toBe(true);
  });
});

describe('defaultDisplayName', () => {
  it('uses the email local part, then the masked phone, then a fallback', () => {
    expect(defaultDisplayName('ravi.k@example.com', null)).toBe('ravi.k');
    expect(defaultDisplayName(null, '+919876543210')).toBe('+91 98XXX XX210');
    expect(defaultDisplayName('not-an-email', 'bad')).toBe('New user');
    expect(defaultDisplayName(null, null)).toBe('New user');
  });
});

describe('UserProfile', () => {
  it('starts active, unregistered, with default preferences', () => {
    const p = profile();
    expect(p.status).toBe('active');
    expect(p.isRegistered).toBe(false);
    expect(p.props.preferences).toEqual(DEFAULT_PREFERENCES);
    expect(p.deletionScheduledFor).toBeNull();
    expect(p.props.version).toBe(1);
  });

  it('refuses an invalid display name at creation', () => {
    expect(UserProfile.create({ id: USER, displayName: '', now: NOW }).ok).toBe(false);
  });

  it('marks registered once and ignores later calls', () => {
    const first = profile().markRegistered('password', NOW);
    expect(first.props.registeredAt).toEqual(NOW);
    expect(first.props.registrationMethod).toBe('password');
    const again = first.markRegistered('google', LATER);
    expect(again.props.registeredAt).toEqual(NOW);
    expect(again.props.registrationMethod).toBe('password');
  });

  it('renames with validation and bumps updatedAt', () => {
    const renamed = profile().rename('  Ravi  K ', LATER);
    expect(renamed.ok && renamed.value.props.displayName).toBe('Ravi K');
    expect(renamed.ok && renamed.value.props.updatedAt).toEqual(LATER);
    expect(profile().rename('', LATER).ok).toBe(false);
  });

  it('appends to the consent log on every consent change', () => {
    const granted = profile().setMarketingConsent(true, NOW, 'signup');
    if (!granted.ok) throw new Error('unexpected');
    const same = granted.value.setMarketingConsent(true, LATER, 'profile_settings');
    if (!same.ok) throw new Error('unexpected');
    expect(same.value.props.marketingConsent).toBe(true);
    expect(same.value.props.consentLog).toEqual([
      { key: 'marketing', granted: true, at: NOW.toISOString(), source: 'signup' },
      { key: 'marketing', granted: true, at: LATER.toISOString(), source: 'profile_settings' },
    ]);
  });

  it('sets and clears the avatar', () => {
    const withAvatar = profile().setAvatar('00000000-0000-4000-8000-0000000000f1' as never, NOW);
    expect(withAvatar.ok && withAvatar.value.props.avatarFileId).toBe(
      '00000000-0000-4000-8000-0000000000f1',
    );
    const cleared = withAvatar.ok ? withAvatar.value.setAvatar(null, NOW) : withAvatar;
    expect(cleared.ok && cleared.value.props.avatarFileId).toBeNull();
  });

  it('syncs contact details from the auth user', () => {
    const synced = profile().syncContact({
      email: 'ravi@example.com',
      phone: '+919876543210',
      emailVerifiedAt: NOW,
      phoneVerifiedAt: null,
    });
    expect(synced.props.email).toBe('ravi@example.com');
    expect(synced.props.emailVerifiedAt).toEqual(NOW);
    expect(synced.props.phoneVerifiedAt).toBeNull();
  });

  it('walks the deletion lifecycle: request, cancel, request, finalize after grace', () => {
    const requested = profile().requestDeletion(NOW, 'account_settings');
    if (!requested.ok) throw new Error('unexpected');
    expect(requested.value.status).toBe('deletion_scheduled');
    expect(requested.value.deletionScheduledFor).toEqual(deletionScheduledFor(NOW));
    expect(requested.value.props.consentLog.at(-1)).toMatchObject({
      key: 'account_deletion',
      granted: true,
    });

    const twice = requested.value.requestDeletion(LATER);
    expect(twice.ok).toBe(false);
    if (!twice.ok) expect(twice.error.code).toBe(CommonErrors.InvalidStateTransition.code);

    const cancelled = requested.value.cancelDeletion(LATER);
    if (!cancelled.ok) throw new Error('unexpected');
    expect(cancelled.value.status).toBe('active');
    expect(cancelled.value.props.deletionRequestedAt).toBeNull();
    expect(cancelled.value.props.consentLog.at(-1)).toMatchObject({
      key: 'account_deletion',
      granted: false,
    });
    expect(cancelled.value.cancelDeletion(LATER).ok).toBe(false);

    const tooEarly = requested.value.finalizeDeletion(LATER);
    expect(tooEarly.ok).toBe(false);
    if (!tooEarly.ok) expect(tooEarly.error.details.reason).toBe('grace period not over');

    const due = new Date(NOW.getTime() + DELETION_GRACE_DAYS * 86_400_000);
    const finalized = requested.value
      .syncContact({
        email: 'ravi@example.com',
        phone: '+919876543210',
        emailVerifiedAt: NOW,
        phoneVerifiedAt: NOW,
      })
      .finalizeDeletion(due);
    if (!finalized.ok) throw new Error('unexpected');
    expect(finalized.value.status).toBe('deleted');
    expect(finalized.value.props.displayName).toBe('Deleted user');
    expect(finalized.value.props.email).toBeNull();
    expect(finalized.value.props.phone).toBeNull();
    expect(finalized.value.props.deletedAt).toEqual(due);
    expect(finalized.value.finalizeDeletion(due).ok).toBe(false);
  });

  it('refuses edits on a deleted profile', () => {
    const deleted = UserProfile.rehydrate({
      ...profile().props,
      deletionRequestedAt: NOW,
      deletedAt: LATER,
    });
    for (const result of [
      deleted.rename('x', LATER),
      deleted.setAvatar(null, LATER),
      deleted.setMarketingConsent(true, LATER, 's'),
      deleted.updatePreferences(DEFAULT_PREFERENCES, LATER),
    ]) {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe(IdentityErrors.AccountDeleted.code);
    }
  });
});

describe('profile lifecycle table', () => {
  it('matches the documented transitions exactly', () => {
    expect(PROFILE_TRANSITIONS).toEqual({
      active: { request_deletion: 'deletion_scheduled' },
      deletion_scheduled: { cancel_deletion: 'active', finalize_deletion: 'deleted' },
      deleted: {},
    });
    expect(canTransitionProfile('active', 'request_deletion')).toBe(true);
    expect(canTransitionProfile('active', 'cancel_deletion')).toBe(false);
    expect(transitionProfile('deleted', 'request_deletion').ok).toBe(false);
    expect(transitionProfile('deletion_scheduled', 'finalize_deletion')).toEqual({
      ok: true,
      value: 'deleted',
    });
  });

  it('schedules deletion 30 days after the request', () => {
    expect(deletionScheduledFor(NOW).toISOString()).toBe('2026-05-01T09:00:00.000Z');
  });
});

describe('requireVerifiedContact', () => {
  it('returns only the verified contacts', () => {
    const p = profile({
      email: 'ravi@example.com',
      phone: '+919876543210',
      emailVerifiedAt: NOW,
      phoneVerifiedAt: null,
    });
    expect(requireVerifiedContact(p)).toEqual({
      ok: true,
      value: { email: 'ravi@example.com', phone: null },
    });
  });

  it('fails when nothing is verified or the account is deleted', () => {
    const unverified = requireVerifiedContact(profile({ email: 'ravi@example.com' }));
    expect(unverified.ok).toBe(false);
    if (!unverified.ok) expect(unverified.error.code).toBe(IdentityErrors.ContactNotVerified.code);
    const deleted = UserProfile.rehydrate({
      ...profile({ email: 'r@example.com', emailVerifiedAt: NOW }).props,
      deletedAt: NOW,
    });
    const gone = requireVerifiedContact(deleted);
    expect(gone.ok).toBe(false);
    if (!gone.ok) expect(gone.error.code).toBe(IdentityErrors.AccountDeleted.code);
  });
});
