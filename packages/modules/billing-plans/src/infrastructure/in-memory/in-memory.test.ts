import {
  WELL_KNOWN,
  createTestHarness,
  describeContract,
  resetIds,
  testIds,
} from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  billingInvoiceRepositoryContract,
  entitlementServiceContract,
  planRepositoryContract,
  subscriptionRepositoryContract,
  usageCounterSourceContract,
} from '../__contracts__';
import { createInMemoryBillingPlans } from '../composition';
import { InMemoryEntitlementService } from './entitlement-service';

function build() {
  resetIds();
  const harness = createTestHarness();
  const module = createInMemoryBillingPlans({
    clock: harness.clock,
    ids: testIds,
    publisher: harness.bus,
  });
  return { harness, module };
}

describeContract(
  'PlanRepository',
  () => build().module.deps.plans,
  planRepositoryContract,
  'in-memory',
);

describeContract(
  'SubscriptionRepository',
  () => {
    const { harness, module } = build();
    return {
      repository: module.deps.subscriptions,
      clock: harness.clock,
      organizationId: WELL_KNOWN.organizationA,
      otherOrganizationId: WELL_KNOWN.organizationB,
    };
  },
  subscriptionRepositoryContract,
  'in-memory',
);

describeContract(
  'BillingInvoiceRepository',
  () => {
    const { module } = build();
    return {
      invoices: module.deps.invoices,
      subscriptions: module.deps.subscriptions,
      organizationId: WELL_KNOWN.organizationA,
    };
  },
  billingInvoiceRepositoryContract,
  'in-memory',
);

describeContract(
  'EntitlementService',
  async () => {
    const { module } = build();
    await module.deps.subscriptions.start({
      organizationId: WELL_KNOWN.organizationA,
      planCode: 'growth',
      trialPlanCode: null,
      billingCycle: 'month',
      actorId: null,
      correlationId: 'c',
    });
    module.usage.set(WELL_KNOWN.organizationA, 'staff', 4);
    return {
      service: module.entitlements,
      growthOrganization: WELL_KNOWN.organizationA,
      fallbackOrganization: WELL_KNOWN.organizationB,
    };
  },
  entitlementServiceContract,
  'in-memory',
);

describeContract(
  'UsageCounterSource',
  () => {
    const { module } = build();
    module.usage.set(WELL_KNOWN.organizationA, 'staff', 2);
    module.usage.set(WELL_KNOWN.organizationA, 'locations', 1);
    return { source: module.usage, organizationId: WELL_KNOWN.organizationA };
  },
  usageCounterSourceContract,
  'in-memory',
);

describe('InMemoryEntitlementService overrides', () => {
  it('is configurable per test without a store, and overrides win over the store', async () => {
    const service = new InMemoryEntitlementService({ defaultAllow: false });
    expect(await service.can(WELL_KNOWN.organizationA, 'pos')).toBe(false);
    service.grant(WELL_KNOWN.organizationA, 'pos');
    expect(await service.can(WELL_KNOWN.organizationA, 'pos')).toBe(true);
    service.deny(WELL_KNOWN.organizationA, 'pos');
    expect(await service.can(WELL_KNOWN.organizationA, 'pos')).toBe(false);
    expect(await service.limit(WELL_KNOWN.organizationA, 'staff')).toMatchObject({
      limit: null,
      remaining: null,
    });
    service.setLimit(WELL_KNOWN.organizationA, 'staff', 2, 2);
    expect(await service.limit(WELL_KNOWN.organizationA, 'staff')).toMatchObject({
      limit: 2,
      used: 2,
      remaining: 0,
      exhausted: true,
    });
    service.clearOverrides(WELL_KNOWN.organizationA);
    expect(await service.can(WELL_KNOWN.organizationA, 'pos')).toBe(false);
    const permissive = new InMemoryEntitlementService();
    expect(await permissive.can(WELL_KNOWN.organizationA, 'pos')).toBe(true);
    permissive.setLimit(WELL_KNOWN.organizationA, 'staff', 1);
    permissive.clearOverrides();
    expect(await permissive.limit(WELL_KNOWN.organizationA, 'staff')).toMatchObject({
      limit: null,
    });
    const { module } = build();
    module.entitlements.deny(WELL_KNOWN.organizationA, 'coupons');
    expect(await module.entitlements.can(WELL_KNOWN.organizationA, 'coupons')).toBe(false);
    expect(await module.entitlements.can(WELL_KNOWN.organizationA, 'accounting.basic')).toBe(true);
    module.store.plans.clear();
    expect(await module.entitlements.can(WELL_KNOWN.organizationA, 'accounting.basic')).toBe(true);
  });

  it('seeds the store with the given plans and resets', () => {
    const { module } = build();
    expect([...module.store.plans.keys()]).toEqual(['starter', 'growth', 'pro']);
    expect(
      module.store.nextInvoiceNumber(WELL_KNOWN.organizationA, new Date('2026-03-31T00:00:00Z')),
    ).toBe('PRV/2025-26/0001');
    expect(
      module.store.nextInvoiceNumber(WELL_KNOWN.organizationA, new Date('2026-04-01T00:00:00Z')),
    ).toBe('PRV/2026-27/0001');
    expect(
      module.store.nextInvoiceNumber(WELL_KNOWN.organizationA, new Date('2026-04-02T00:00:00Z')),
    ).toBe('PRV/2026-27/0002');
    module.store.reset();
    expect(
      module.store.nextInvoiceNumber(WELL_KNOWN.organizationA, new Date('2026-04-02T00:00:00Z')),
    ).toBe('PRV/2026-27/0001');
  });
});
