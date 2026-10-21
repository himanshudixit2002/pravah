import { CommonErrors } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { IdentityErrors } from '../domain/errors';
import { createIdentityTestWorld, type IdentityTestWorld } from '../infrastructure/testing';

describe('RegisterUserUseCase', () => {
  let world: IdentityTestWorld;

  beforeEach(() => {
    world = createIdentityTestWorld();
  });

  it('completes the trigger-created profile and emits UserRegistered once', async () => {
    const session = await world.signUp('ravi@example.com');
    const ctx = world.ctxFor(session.user.id);
    const trigger = await world.ia.profiles.findById(session.user.id);
    expect(trigger.ok && trigger.value?.isRegistered).toBe(false);
    expect(trigger.ok && trigger.value?.props.displayName).toBe('ravi');

    const first = await world.ia.module.registerUser.execute(
      { method: 'password', displayName: 'Ravi Kumar', email: session.user.email, locale: 'hi-IN' },
      ctx,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.created).toBe(true);
    expect(first.value.profile).toMatchObject({
      id: session.user.id,
      displayName: 'Ravi Kumar',
      email: 'ravi@example.com',
      status: 'active',
      preferences: { locale: 'hi-IN', timezone: 'Asia/Kolkata' },
    });
    expect(first.value.profile.emailVerifiedAt).not.toBeNull();
    expect(first.value.profile.registeredAt).toBe('2026-04-01T09:00:00.000Z');

    const events = world.harness.bus.ofName('UserRegistered');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toEqual({
      userId: session.user.id,
      email: 'ravi@example.com',
      phone: null,
      method: 'password',
    });
    expect(events[0]?.actorId).toBe(session.user.id);

    const second = await world.ia.module.registerUser.execute(
      { method: 'google', displayName: 'Someone Else' },
      ctx,
    );
    expect(second.ok && second.value.created).toBe(false);
    expect(second.ok && second.value.profile.displayName).toBe('Ravi Kumar');
    expect(world.harness.bus.ofName('UserRegistered')).toHaveLength(1);
  });

  it('derives a display name and creates the row when no trigger ran', async () => {
    const userId = world.ids.next<'UserId'>();
    const result = await world.ia.module.registerUser.execute(
      { method: 'phone_otp', phone: '+919876543210' },
      world.ctxFor(userId),
    );
    expect(result.ok && result.value.profile.displayName).toBe('+91 98XXX XX210');
    expect(result.ok && result.value.profile.phone).toBe('+919876543210');
    expect(world.harness.bus.ofName('UserRegistered')[0]?.payload.phone).toBe('+919876543210');
  });

  it('requires a signed-in actor and validates input', async () => {
    const anonymous = await world.ia.module.registerUser.execute(
      { method: 'password' },
      world.ctxFor(null),
    );
    expect(anonymous.ok).toBe(false);
    if (!anonymous.ok) expect(anonymous.error.code).toBe(CommonErrors.Unauthenticated.code);

    const invalid = await world.ia.module.registerUser.execute(
      { method: 'carrier-pigeon' as never },
      world.ctxFor(world.ids.next<'UserId'>()),
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error.code).toBe(CommonErrors.ValidationFailed.code);

    const badZone = await world.ia.module.registerUser.execute(
      { method: 'password', timezone: 'Nowhere/Land' },
      world.ctxFor(world.ids.next<'UserId'>()),
    );
    expect(badZone.ok).toBe(false);
    if (!badZone.ok) expect(badZone.error.code).toBe(IdentityErrors.InvalidTimezone.code);
  });
});
