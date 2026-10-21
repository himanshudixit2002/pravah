import { asId, type UserId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type PushTokenRepository, type RegisterTokenCommand } from '../../domain/ports';

const userA = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001');
const userB = asId<'UserId'>('bbbbbbbb-0000-4000-8000-000000000001');
const at = new Date('2026-04-01T09:00:00.000Z');
let counter = 0;

function command(
  userId: UserId,
  token: string,
  overrides: Partial<RegisterTokenCommand> = {},
): RegisterTokenCommand {
  counter += 1;
  return {
    id: asId<'PushTokenId'>(`00000000-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`),
    userId,
    token,
    platform: 'android',
    deviceId: 'device-1',
    appVersion: '1.0.0',
    at,
    ...overrides,
  };
}

/** Ownership follows the login, logout hides the device, provider errors retire it. */
export const pushTokenRepositoryContract: ContractSuite<PushTokenRepository> = (factory) => {
  it('registers a token and lists it as active for the user', async () => {
    const repo = await factory();
    const token = `ExponentPushToken[contract-${counter}-register]`;
    const registered = await repo.register(command(userA, token));
    expect(registered.ok).toBe(true);
    const active = await repo.findActiveByUsers([userA]);
    expect(active.ok && active.value.map((t) => t.token)).toEqual([token]);
  });

  it('moves a re-registered token to the new user', async () => {
    const repo = await factory();
    const token = `ExponentPushToken[contract-${counter}-move]`;
    await repo.register(command(userA, token));
    const moved = await repo.register(command(userB, token, { deviceId: 'device-2' }));
    expect(moved.ok && moved.value.userId).toBe(userB);
    expect(moved.ok && moved.value.deviceId).toBe('device-2');
    const forA = await repo.findActiveByUsers([userA]);
    const forB = await repo.findActiveByUsers([userB]);
    expect(forA.ok && forA.value).toEqual([]);
    expect(forB.ok && forB.value.map((t) => t.token)).toEqual([token]);
  });

  it("unregisters only the owner's token and reports whether anything changed", async () => {
    const repo = await factory();
    const token = `ExponentPushToken[contract-${counter}-logout]`;
    await repo.register(command(userA, token));
    const notOwner = await repo.unregister(userB, token, at);
    expect(notOwner).toEqual({ ok: true, value: false });
    const owner = await repo.unregister(userA, token, at);
    expect(owner).toEqual({ ok: true, value: true });
    const active = await repo.findActiveByUsers([userA]);
    expect(active.ok && active.value).toEqual([]);
    const again = await repo.unregister(userA, token, at);
    expect(again).toEqual({ ok: true, value: false });
  });

  it('re-registering an unregistered token makes it active again', async () => {
    const repo = await factory();
    const token = `ExponentPushToken[contract-${counter}-revive]`;
    await repo.register(command(userA, token));
    await repo.unregister(userA, token, at);
    await repo.register(command(userA, token));
    const active = await repo.findActiveByUsers([userA]);
    expect(active.ok && active.value.map((t) => t.token)).toEqual([token]);
  });

  it('invalidates tokens by value and counts the ones it changed', async () => {
    const repo = await factory();
    const t1 = `ExponentPushToken[contract-${counter}-inv1]`;
    const t2 = `ExponentPushToken[contract-${counter}-inv2]`;
    await repo.register(command(userA, t1));
    await repo.register(command(userA, t2));
    const first = await repo.invalidate([t1, 'ExponentPushToken[unknown]'], at);
    expect(first).toEqual({ ok: true, value: 1 });
    const second = await repo.invalidate([t1], at);
    expect(second).toEqual({ ok: true, value: 0 });
    const active = await repo.findActiveByUsers([userA]);
    expect(active.ok && active.value.map((t) => t.token)).toEqual([t2]);
  });
};
