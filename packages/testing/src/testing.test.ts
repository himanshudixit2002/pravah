import { ok } from '@pravah/kernel';
import { OrganizationCreated, defineHandler } from '@pravah/events';
import { describe, expect, it } from 'vitest';
import {
  InMemoryIdempotencyStore,
  WELL_KNOWN,
  aPhone,
  anEmail,
  createTestHarness,
  money,
  nextId,
  resetIds,
} from './index';

describe('testing helpers', () => {
  it('provides deterministic factories', () => {
    resetIds();
    expect(nextId()).toBe('00000000-0000-4000-8000-000000000001');
    expect(money.inr('10').amount).toBe(1000n);
    expect(money.paise(5).amount).toBe(5n);
    expect(money.zero().isZero()).toBe(true);
    expect(anEmail().value).toBe('tester@example.com');
    expect(aPhone().e164).toBe('+919876543210');
    expect(WELL_KNOWN.organizationA).not.toBe(WELL_KNOWN.organizationB);
  });

  it('wires a harness that dispatches events', async () => {
    const h = createTestHarness();
    const seen: string[] = [];
    h.subscribe([
      defineHandler({
        name: 't',
        event: 'OrganizationCreated',
        handle: (e) => (seen.push(e.payload.slug), Promise.resolve(ok())),
      }),
    ]);
    await h.bus.publish([
      OrganizationCreated.create(
        {
          organizationId: WELL_KNOWN.organizationA,
          name: 'x',
          slug: 'x',
          planCode: 'starter',
          ownerUserId: WELL_KNOWN.ownerA,
          categoryKeys: [],
        },
        { id: nextId(), occurredAt: h.clock.now() },
      ),
    ]);
    expect(seen).toEqual(['x']);
    expect(h.clock.now().toISOString()).toBe('2026-04-01T09:00:00.000Z');
    expect(h.random.int(10)).toBeLessThan(10);
    const store = new InMemoryIdempotencyStore();
    store.set('k', 1);
    expect(store.get<number>('k')).toBe(1);
    expect(store.has('k')).toBe(true);
  });
});
