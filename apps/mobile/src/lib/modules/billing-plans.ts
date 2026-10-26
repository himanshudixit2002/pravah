import { createSupabaseBillingPlans, type BillingPlansModule } from '@pravah/billing-plans';
import { type Clock, type Logger } from '@pravah/kernel';
import { type SupabaseClient } from '@supabase/supabase-js';

/**
 * billing-plans on the device: plans, the organization's subscription, usage meters, upgrade
 * prompts and the `EntitlementService` other modules gate on. Member queries read through the
 * `billing_*` security-definer functions, so a cashier still sees the effective plan; operator
 * use cases are refused server-side for anyone but platform admins. The event handlers the module
 * also returns belong to the worker and are never registered here.
 */
export type BillingPlansWiring = BillingPlansModule;

export function wireSupabaseBillingPlans(options: {
  readonly client: SupabaseClient;
  readonly clock: Clock;
  readonly logger: Logger;
}): BillingPlansWiring {
  return createSupabaseBillingPlans(options.client, {
    clock: options.clock,
    logger: options.logger,
  });
}
