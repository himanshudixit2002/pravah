import { describe, expect, it } from 'vitest';
import * as api from './index';

describe('billing-plans public API', () => {
  it('exposes the module name, factories, use cases, ports and contracts', () => {
    expect(api.MODULE_NAME).toBe('billing-plans');
    expect(typeof api.createInMemoryBillingPlans).toBe('function');
    expect(typeof api.createSupabaseBillingPlans).toBe('function');
    expect(typeof api.createBillingPlansModule).toBe('function');
    expect(api.StartSubscriptionUseCase).toBeDefined();
    expect(api.ChangePlanUseCase).toBeDefined();
    expect(api.RecordPlatformPaymentUseCase).toBeDefined();
    expect(api.SupabaseEntitlementService).toBeDefined();
    expect(api.InMemoryEntitlementService).toBeDefined();
    expect(api.BillingErrors.PlanNotFound.code).toBe('BILLING_PLAN_NOT_FOUND');
    expect(api.PlanDtoSchema).toBeDefined();
    expect(api.prorate).toBeTypeOf('function');
    expect(api.defaultPlans()).toHaveLength(3);
  });
});
