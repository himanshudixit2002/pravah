import {
  createSupabaseOrganizations,
  type ClosureRequest,
  type OrganizationsModule,
  type VerificationRequest,
} from '@pravah/organizations';
import { type AsyncResult, type EntitlementService, type OrganizationId } from '@pravah/kernel';
import { type SupabaseClient } from '@supabase/supabase-js';
import { type Platform } from '../platform';

/** Live slug checks for sign-up and onboarding (`org_slug_available`, callable by visitors). */
export interface OrganizationSlugLookup {
  slugExists(slug: string): AsyncResult<boolean>;
}

/**
 * The open verification and closure requests of an organization (RLS: its members). Exposed as
 * read ports until organizations offers queries for them (SHELL_REQUESTS, company item 3).
 */
export interface PendingOrganizationRequests {
  readonly verifications: {
    findPending(organizationId: OrganizationId): AsyncResult<VerificationRequest | null>;
  };
  readonly closures: {
    findPending(organizationId: OrganizationId): AsyncResult<ClosureRequest | null>;
  };
}

export interface OrganizationsWiring {
  readonly module: OrganizationsModule;
  readonly slugs: OrganizationSlugLookup;
  readonly pendingRequests: PendingOrganizationRequests;
}

/**
 * organizations on the given client (the user's: every read and write is RLS-bound to the member;
 * the anon client for visitors). Multi-table writes are `org_*` SQL functions that append their own
 * outbox events (`outboxAppendedBySql`); branch and staff limits come from billing-plans'
 * `EntitlementService`.
 */
export function wireOrganizations(
  client: SupabaseClient,
  platform: Platform,
  entitlements: EntitlementService,
): OrganizationsWiring {
  const { deps, module } = createSupabaseOrganizations({
    supabase: client,
    entitlements,
    clock: platform.clock,
    ids: platform.ids,
    random: platform.random,
  });
  return {
    module,
    slugs: deps.organizations,
    pendingRequests: { verifications: deps.verifications, closures: deps.closures },
  };
}
