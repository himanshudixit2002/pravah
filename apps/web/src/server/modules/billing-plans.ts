import { createSupabaseBillingPlans, type BillingPlansModule } from '@pravah/billing-plans';
import { type SupabaseClient } from '@supabase/supabase-js';
import { type Platform } from '../platform';

/**
 * billing-plans on the user client. Members read their subscription, usage and entitlements
 * through the member-callable `billing_*` functions; writes are SQL functions that re-check
 * `billing.manage`. `entitlements` is the `EntitlementService` every other module gates on.
 * The public container passes the anon client (plans are readable by anyone).
 */
export function wireBillingPlans(client: SupabaseClient, platform: Platform): BillingPlansModule {
  return createSupabaseBillingPlans(client, { clock: platform.clock, logger: platform.logger });
}
