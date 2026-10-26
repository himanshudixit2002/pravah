import { createSupabaseOrganizations } from '@pravah/organizations';
import { createWorkerBilling } from './billing-plans';
import { type ModuleRegistration } from './types';

/**
 * Handlers: `OrganizationVerified` and `VerificationDecided` stamp `verified_at`,
 * `SubscriptionChanged` mirrors the plan code. The SQL functions append their own events, so the
 * module keeps its default `outboxAppendedBySql` publisher.
 */
export const organizationsRegistration: ModuleRegistration = {
  module: 'organizations',
  handlers: (services) =>
    createSupabaseOrganizations({
      supabase: services.supabase,
      entitlements: createWorkerBilling(services).entitlements,
      clock: services.platform.clock,
      ids: services.platform.ids,
      random: services.platform.random,
    }).module.handlers,
};
