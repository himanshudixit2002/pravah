import { unwrapOrThrow } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { createPlan } from '../../domain/plan';
import { type PlanRepository } from '../../domain/ports';

/** Every PlanRepository adapter: seeded defaults, ordering, visibility, optimistic saves. */
export const planRepositoryContract: ContractSuite<PlanRepository> = (factory) => {
  it('finds seeded plans by code and lists public plans in order', async () => {
    const repo = await factory();
    const growth = await repo.findByCode('growth');
    expect(growth.ok && growth.value?.priceMonth.amount).toBe(99_900n);
    const missing = await repo.findByCode('nope');
    expect(missing.ok && missing.value).toBeNull();
    const listed = await repo.listPublic();
    expect(listed.ok && listed.value.map((p) => p.code)).toEqual(['starter', 'growth', 'pro']);
  });

  it('creates, updates with version checks, and hides retired plans', async () => {
    const repo = await factory();
    const plan = unwrapOrThrow(
      createPlan({
        code: 'team',
        name: 'Team',
        priceMonthMinor: 1,
        priceYearMinor: 10,
        features: ['pos'],
        limits: { staff: 5 },
        sortOrder: 15,
      }),
    );
    const created = await repo.save(plan, null);
    expect(created.ok && created.value.version).toBe(1);
    const duplicate = await repo.save(plan, null);
    expect(!duplicate.ok && duplicate.error.code).toBe('BILLING_PLAN_EXISTS');
    const stale = await repo.save({ ...plan, name: 'Stale' }, 9);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const updated = await repo.save({ ...plan, name: 'Team Plus', isPublic: false }, 1);
    expect(updated.ok && updated.value).toMatchObject({ name: 'Team Plus', version: 2 });
    const unknown = await repo.save({ ...plan, code: 'ghost' }, 1);
    expect(!unknown.ok && unknown.error.code).toBe('BILLING_PLAN_NOT_FOUND');
    const publicPlans = await repo.listPublic();
    expect(publicPlans.ok && publicPlans.value.some((p) => p.code === 'team')).toBe(false);
    const all = await repo.listAll();
    expect(all.ok && all.value.map((p) => p.code)).toEqual(['starter', 'team', 'growth', 'pro']);
  });
};
