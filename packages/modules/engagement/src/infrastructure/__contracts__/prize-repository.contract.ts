import { Money, asId, type OrganizationId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type PrizeRepository } from '../../domain/ports';
import { Prize } from '../../domain/prize';

export interface PrizeRepositoryFixture {
  readonly prizes: PrizeRepository;
  readonly organizationId: OrganizationId;
  readonly otherOrganizationId: OrganizationId;
  readonly now: Date;
}

function prize(organizationId: OrganizationId, id: string, now: Date, stock = 2): Prize {
  const r = Prize.create({
    id: asId(id),
    organizationId,
    name: 'Smart watch',
    value: Money.of(250_000, 'INR'),
    costSource: 'cash',
    fulfilmentMethods: ['pickup'],
    stock,
    now,
  });
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

export const prizeRepositoryContract: ContractSuite<PrizeRepositoryFixture> = (factory) => {
  it('stores, finds and lists prizes per tenant', async () => {
    const f = await factory();
    const a = prize(f.organizationId, '10000000-0000-4000-8000-000000000101', f.now);
    expect((await f.prizes.insert(a)).ok).toBe(true);
    const found = await f.prizes.findById(f.organizationId, a.id);
    expect(found.ok && found.value?.snapshot().name).toBe('Smart watch');
    const elsewhere = await f.prizes.findById(f.otherOrganizationId, a.id);
    expect(elsewhere).toEqual({ ok: true, value: null });
    const listed = await f.prizes.list({
      organizationId: f.organizationId,
      includeInactive: false,
      page: { limit: 10 },
    });
    expect(listed.ok && listed.value.items.map((p) => p.id)).toEqual([a.id]);
  });

  it('saves catalog fields under optimistic concurrency without touching stock', async () => {
    const f = await factory();
    const a = prize(f.organizationId, '10000000-0000-4000-8000-000000000102', f.now, 5);
    await f.prizes.insert(a);
    a.update({ name: 'Watch Pro' }, f.now);
    a.adjustStock(-5, f.now);
    const saved = await f.prizes.save(a, 1);
    expect(
      saved.ok && [saved.value.snapshot().name, saved.value.stock, saved.value.version],
    ).toEqual(['Watch Pro', 5, 2]);
    const stale = await f.prizes.save(a, 1);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });

  it('adjusts stock atomically and never below zero', async () => {
    const f = await factory();
    const a = prize(f.organizationId, '10000000-0000-4000-8000-000000000103', f.now, 1);
    await f.prizes.insert(a);
    const up = await f.prizes.adjustStock(f.organizationId, a.id, 3, 'restocked');
    expect(up.ok && up.value.stock).toBe(4);
    const down = await f.prizes.adjustStock(f.organizationId, a.id, -9, 'counted');
    expect(!down.ok && down.error.code).toBe('PRIZE_STOCK_INSUFFICIENT');
  });
};
