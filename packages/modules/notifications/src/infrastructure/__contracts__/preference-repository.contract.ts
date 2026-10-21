import { asId, type UserId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type PreferenceRepository } from '../../domain/ports';
import { type NotificationPreference } from '../../domain/preferences';

const userA = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001');
const userB = asId<'UserId'>('bbbbbbbb-0000-4000-8000-000000000001');

function pref(
  userId: UserId,
  overrides: Partial<NotificationPreference> = {},
): NotificationPreference {
  return {
    userId,
    category: 'orders',
    push: true,
    inApp: true,
    email: false,
    quietHours: null,
    timezone: null,
    ...overrides,
  };
}

export const preferenceRepositoryContract: ContractSuite<PreferenceRepository> = (factory) => {
  it('returns nothing for a user without stored preferences', async () => {
    const repo = await factory();
    expect(await repo.findByUser(userA)).toEqual({ ok: true, value: [] });
    const many = await repo.findByUsers([userA]);
    expect(many.ok && many.value.size).toBe(0);
  });

  it('upserts per (user, category) and round-trips quiet hours and timezone', async () => {
    const repo = await factory();
    const saved = await repo.upsert([
      pref(userA, { quietHours: { start: '22:00', end: '07:00' }, timezone: 'Asia/Kolkata' }),
      pref(userA, { category: 'draws', push: false }),
    ]);
    expect(saved.ok).toBe(true);
    const again = await repo.upsert([
      pref(userA, {
        email: true,
        quietHours: { start: '22:00', end: '07:00' },
        timezone: 'Asia/Kolkata',
      }),
    ]);
    expect(again.ok).toBe(true);
    const found = await repo.findByUser(userA);
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    const orders = found.value.find((p) => p.category === 'orders');
    expect(orders).toEqual(
      pref(userA, {
        email: true,
        quietHours: { start: '22:00', end: '07:00' },
        timezone: 'Asia/Kolkata',
      }),
    );
    expect(found.value.find((p) => p.category === 'draws')?.push).toBe(false);
    expect(found.value).toHaveLength(2);
  });

  it('maps several users at once, keyed by user then category', async () => {
    const repo = await factory();
    await repo.upsert([
      pref(userA),
      pref(userB, { category: 'claims', inApp: false, push: false }),
    ]);
    const many = await repo.findByUsers([userA, userB]);
    expect(many.ok).toBe(true);
    if (!many.ok) return;
    expect(many.value.get(userA)?.get('orders')?.push).toBe(true);
    expect(many.value.get(userB)?.get('claims')?.inApp).toBe(false);
    expect(many.value.get(userB)?.has('orders')).toBe(false);
  });
};
