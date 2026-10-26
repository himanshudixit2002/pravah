import { createSupabaseBillingPlans, type BillingPlansModule } from '@pravah/billing-plans';
import { withLimit } from '../jobs';
import { type ModuleRegistration, type WorkerServices } from './types';

/** billing-plans on the service role; organizations reuses its `EntitlementService`. */
export function createWorkerBilling(services: WorkerServices): BillingPlansModule {
  return createSupabaseBillingPlans(services.supabase, {
    clock: services.platform.clock,
    logger: services.platform.logger,
  });
}

/**
 * Handlers: `OrganizationCreated` (start the subscription), `PaymentCaptured` / `PaymentFailed`
 * (platform invoices and dunning), `SubscriptionChanged` (entitlement cache). Job: renewals, trial
 * ends, scheduled downgrades, cancellations and expiries, hourly.
 */
export const billingPlansRegistration: ModuleRegistration = {
  module: 'billing-plans',
  handlers: (services) => createWorkerBilling(services).handlers,
  jobs: (services) => [
    {
      name: 'subscription_renewal',
      module: 'billing-plans',
      schedule: '15 * * * *',
      description:
        'Renew due subscriptions: trial ends, period renewals, scheduled downgrades, cancellations and expiries.',
      run: (input, ctx) =>
        createWorkerBilling(services).runDueRenewals.execute(withLimit(input), ctx),
    },
  ],
};
