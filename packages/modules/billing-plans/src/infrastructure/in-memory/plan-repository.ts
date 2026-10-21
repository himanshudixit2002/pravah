import { CommonErrors, err, ok, type AsyncResult } from '@pravah/kernel';
import { BillingErrors } from '../../domain/errors';
import { comparePlans, type Plan, type PlanCode } from '../../domain/plan';
import { type PlanRepository } from '../../domain/ports';
import { type InMemoryBillingStore } from './store';

export class InMemoryPlanRepository implements PlanRepository {
  constructor(private readonly store: InMemoryBillingStore) {}

  findByCode(code: PlanCode): AsyncResult<Plan | null> {
    return Promise.resolve(ok(this.store.plans.get(code) ?? null));
  }

  listPublic(): AsyncResult<readonly Plan[]> {
    return Promise.resolve(ok(this.sorted().filter((plan) => plan.isPublic)));
  }

  listAll(): AsyncResult<readonly Plan[]> {
    return Promise.resolve(ok(this.sorted()));
  }

  save(plan: Plan, expectedVersion: number | null): AsyncResult<Plan> {
    const existing = this.store.plans.get(plan.code);
    if (expectedVersion === null) {
      if (existing) return Promise.resolve(err(BillingErrors.PlanExists({ planCode: plan.code })));
      const created = { ...plan, version: 1 };
      this.store.plans.set(plan.code, created);
      return Promise.resolve(ok(created));
    }
    if (!existing) return Promise.resolve(err(BillingErrors.PlanNotFound({ planCode: plan.code })));
    if (existing.version !== expectedVersion) {
      return Promise.resolve(
        err(CommonErrors.Conflict({ expected: expectedVersion, actual: existing.version })),
      );
    }
    const updated = { ...plan, version: existing.version + 1 };
    this.store.plans.set(plan.code, updated);
    return Promise.resolve(ok(updated));
  }

  private sorted(): Plan[] {
    return [...this.store.plans.values()].sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return comparePlans(a, b);
    });
  }
}
