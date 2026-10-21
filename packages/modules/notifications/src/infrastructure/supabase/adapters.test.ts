import { FixedClock, asId } from '@pravah/kernel';
import { WELL_KNOWN, describeContract } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  type NotificationRepository,
  type PushTokenRepository,
  type RegisterTokenCommand,
} from '../../domain/ports';
import {
  notificationRepositoryContract,
  preferenceRepositoryContract,
  pushTokenRepositoryContract,
} from '../__contracts__';
import { SupabaseDeliveryLog } from './delivery-log';
import { mapSupabaseError } from './errors';
import { FakeSupabase } from './fake-supabase';
import {
  SupabaseCustomerUserLookup,
  SupabaseOrganizationLookup,
  SupabaseOrganizationMemberLookup,
  SupabaseUserContactLookup,
} from './lookups';
import { SupabaseNotificationRepository } from './notification-repository';
import { SupabasePreferenceRepository } from './preference-repository';
import { SupabasePushTokenRepository } from './push-token-repository';

/**
 * The SQL functions read `auth.uid()`; the contract passes user ids explicitly. These wrappers set the
 * fake session from the argument before delegating, which is exactly what the app's per-request client does.
 */
function userScoped(db: FakeSupabase, inner: NotificationRepository): NotificationRepository {
  return {
    enqueue: (c) => inner.enqueue(c),
    findById: (id) => inner.findById(id),
    listInbox: (u, q, now) => inner.listInbox(u, q, now),
    markRead: (u, ids, at) => (db.authenticateAs(u), inner.markRead(u, ids, at)),
    markAllRead: (u, at) => (db.authenticateAs(u), inner.markAllRead(u, at)),
    unreadCount: (u, now) => (db.authenticateAs(u), inner.unreadCount(u, now)),
    findDue: (now, limit) => inner.findDue(now, limit),
    assignBatch: (ids, batch) => inner.assignBatch(ids, batch),
    cancelPending: (u, key, now) => inner.cancelPending(u, key, now),
  };
}

function tokenScoped(db: FakeSupabase, inner: PushTokenRepository): PushTokenRepository {
  return {
    register: (c: RegisterTokenCommand) => (db.authenticateAs(c.userId), inner.register(c)),
    unregister: (u, token, at) => (db.authenticateAs(u), inner.unregister(u, token, at)),
    findActiveByUsers: (ids) => inner.findActiveByUsers(ids),
    invalidate: (tokens, at) => inner.invalidate(tokens, at),
  };
}

const clock = new FixedClock('2026-04-01T09:00:00.000Z');

describeContract(
  'NotificationRepository + DeliveryLog',
  () => {
    const db = new FakeSupabase({ clock });
    return {
      notifications: userScoped(db, new SupabaseNotificationRepository(db)),
      deliveries: new SupabaseDeliveryLog(db),
    };
  },
  notificationRepositoryContract,
  'supabase over FakeSupabase',
);

describeContract(
  'PushTokenRepository',
  () => {
    const db = new FakeSupabase({ clock });
    return tokenScoped(db, new SupabasePushTokenRepository(db));
  },
  pushTokenRepositoryContract,
  'supabase over FakeSupabase',
);

describeContract(
  'PreferenceRepository',
  () => new SupabasePreferenceRepository(new FakeSupabase({ clock })),
  preferenceRepositoryContract,
  'supabase over FakeSupabase',
);

describe('Supabase lookups', () => {
  const orgA = WELL_KNOWN.organizationA;
  const userA = WELL_KNOWN.ownerA;
  const userB = WELL_KNOWN.ownerB;

  it('resolves members by permission through the SQL function', async () => {
    const db = new FakeSupabase();
    db.seed('members', [
      { organization_id: orgA, user_id: userA, permissions: ['*'] },
      { organization_id: orgA, user_id: userB, permissions: ['inventory.view'] },
      { organization_id: WELL_KNOWN.organizationB, user_id: userB, permissions: ['*'] },
    ]);
    const lookup = new SupabaseOrganizationMemberLookup(db);
    expect(await lookup.findUserIdsWithPermission(orgA, 'inventory.view')).toEqual({
      ok: true,
      value: [userA, userB],
    });
    expect(await lookup.findUserIdsWithPermission(orgA, 'billing.manage')).toEqual({
      ok: true,
      value: [userA],
    });
  });

  it('reads contacts with locale fallback', async () => {
    const db = new FakeSupabase();
    db.seed('auth_users', [
      {
        id: userA,
        email: 'a@example.com',
        phone: '+919876543210',
        locale: 'hi',
        timezone: 'Asia/Kolkata',
      },
      { id: userB, email: null, phone: null, locale: null, timezone: null },
    ]);
    const lookup = new SupabaseUserContactLookup(db);
    const found = await lookup.findContacts([
      userA,
      userB,
      asId<'UserId'>('eeeeeeee-0000-4000-8000-000000000001'),
    ]);
    expect(found.ok && found.value.get(userA)).toEqual({
      userId: userA,
      email: 'a@example.com',
      phone: '+919876543210',
      locale: 'hi-IN',
      timezone: 'Asia/Kolkata',
    });
    expect(found.ok && found.value.get(userB)).toEqual({
      userId: userB,
      email: null,
      phone: null,
      locale: 'en-IN',
      timezone: null,
    });
    expect(found.ok && found.value.size).toBe(2);
    expect(await lookup.findContacts([])).toEqual({ ok: true, value: new Map() });
    expect(await lookup.findUserIdByContact({ email: 'A@EXAMPLE.COM', phone: null })).toEqual({
      ok: true,
      value: userA,
    });
    expect(await lookup.findUserIdByContact({ email: null, phone: '+919876543210' })).toEqual({
      ok: true,
      value: userA,
    });
    expect(await lookup.findUserIdByContact({ email: 'nobody@example.com', phone: null })).toEqual({
      ok: true,
      value: null,
    });
    expect(await lookup.findUserIdByContact({ email: null, phone: null })).toEqual({
      ok: true,
      value: null,
    });
  });

  it('maps customers to users and copes with the customers table being absent', async () => {
    const absent = new SupabaseCustomerUserLookup(new FakeSupabase());
    expect(await absent.findUserIds([WELL_KNOWN.customer1])).toEqual({
      ok: true,
      value: new Map(),
    });
    const db = new FakeSupabase();
    db.seed('customers', [
      { id: WELL_KNOWN.customer1, user_id: userA },
      { id: 'cccccccc-0000-4000-8000-000000000002', user_id: null },
    ]);
    const lookup = new SupabaseCustomerUserLookup(db);
    const found = await lookup.findUserIds([
      WELL_KNOWN.customer1,
      asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000002'),
    ]);
    expect(found.ok && [...found.value.entries()]).toEqual([[WELL_KNOWN.customer1, userA]]);
    expect(await lookup.findUserIds([])).toEqual({ ok: true, value: new Map() });
  });

  it('reads organization summaries from the organizations table', async () => {
    const db = new FakeSupabase();
    db.seed('organizations', [{ id: orgA, display_name: 'Chai Point', timezone: 'Asia/Kolkata' }]);
    const lookup = new SupabaseOrganizationLookup(db);
    const found = await lookup.findSummaries([orgA, WELL_KNOWN.organizationB]);
    expect(found.ok && found.value.get(orgA)).toEqual({
      id: orgA,
      name: 'Chai Point',
      timezone: 'Asia/Kolkata',
    });
    expect(found.ok && found.value.size).toBe(1);
    expect(await lookup.findSummaries([])).toEqual({ ok: true, value: new Map() });
  });

  it('rejects rows that do not match the schema', async () => {
    const db = new FakeSupabase();
    db.seed('organizations', [{ id: 'not-a-uuid', display_name: 'X', timezone: 'UTC' }]);
    const found = await new SupabaseOrganizationLookup(db).findSummaries([
      asId<'OrganizationId'>('not-a-uuid'),
    ]);
    expect(!found.ok && found.error.code).toBe('UNEXPECTED');
    expect(!found.ok && found.error.details.reason).toBe('row validation failed');
  });

  it('surfaces SQL function errors through the error mapper', async () => {
    const db = new FakeSupabase();
    db.authenticateAs(null);
    const repo = new SupabasePushTokenRepository(db);
    const result = await repo.register({
      id: asId<'PushTokenId'>('00000000-0000-4000-8000-000000000001'),
      userId: userA,
      token: 'ExponentPushToken[x]',
      platform: 'android',
      deviceId: null,
      appVersion: null,
      at: clock.now(),
    });
    expect(!result.ok && result.error.code).toBe('UNAUTHENTICATED');
    const unknown = await db.rpc('no_such_function');
    expect(unknown.error && mapSupabaseError(unknown.error).code).toBe('UNEXPECTED');
  });
});

describe('mapSupabaseError', () => {
  it('parses CODE: message conventions, RLS denials and unknowns', () => {
    expect(mapSupabaseError({ message: 'FORBIDDEN: claim.review' })).toMatchObject({
      code: 'FORBIDDEN',
      details: { reason: 'claim.review' },
    });
    expect(mapSupabaseError({ message: 'NOT_FOUND: notification' }).code).toBe('NOT_FOUND');
    expect(mapSupabaseError({ message: 'UNAUTHENTICATED' })).toMatchObject({
      code: 'UNAUTHENTICATED',
      details: { reason: '' },
    });
    expect(mapSupabaseError({ message: 'VALIDATION_FAILED: platform' }).code).toBe(
      'VALIDATION_FAILED',
    );
    expect(mapSupabaseError({ message: 'NOTIFICATION_PUSH_TOKEN_INVALID: too long' }).code).toBe(
      'NOTIFICATION_PUSH_TOKEN_INVALID',
    );
    expect(mapSupabaseError({ message: 'NOTIFICATION_TEMPLATE_NOT_FOUND: x' }).code).toBe(
      'NOTIFICATION_TEMPLATE_NOT_FOUND',
    );
    expect(
      mapSupabaseError({ message: 'new row violates row-level security policy', code: '42501' })
        .code,
    ).toBe('FORBIDDEN');
    const unexpected = mapSupabaseError({
      message: 'connection reset',
      code: '08006',
      details: 'd',
    });
    expect(unexpected.code).toBe('UNEXPECTED');
    expect(unexpected.details).toEqual({
      message: 'connection reset',
      pgCode: '08006',
      pgDetails: 'd',
    });
    expect(mapSupabaseError({ message: 'MYSTERY_CODE: nobody maps this' }).code).toBe('UNEXPECTED');
  });
});
