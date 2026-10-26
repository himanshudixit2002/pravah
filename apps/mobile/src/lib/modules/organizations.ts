import { type MembershipSnapshot } from '@pravah/identity-access';
import {
  asId,
  type BranchId,
  type Clock,
  type EntitlementService,
  type IdGenerator,
  type OrganizationId,
  type RandomnessSource,
} from '@pravah/kernel';
import {
  createSupabaseOrganizations,
  type OrganizationsModule,
  type ResolvedMembership,
} from '@pravah/organizations';
import { type SupabaseClient } from '@supabase/supabase-js';

/**
 * organizations runs whole on the device: every use case is a member action guarded by RLS and
 * the SQL functions (owner rules, branch scope), and its events are appended by those functions,
 * so the Supabase composition's no-op publisher is the right one.
 */
export type OrganizationsWiring = OrganizationsModule;

export interface SupabaseOrganizationsWiringOptions {
  readonly client: SupabaseClient;
  /** billing-plans' entitlement service: staff and location limits gate invites and branches. */
  readonly entitlements: EntitlementService;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly random: RandomnessSource;
}

export function wireSupabaseOrganizations(
  options: SupabaseOrganizationsWiringOptions,
): OrganizationsWiring {
  return createSupabaseOrganizations({
    supabase: options.client,
    entitlements: options.entitlements,
    clock: options.clock,
    ids: options.ids,
    random: options.random,
  }).module;
}

/**
 * organizations answers `resolveMembership` with `permissions: '*' | string[]`; identity-access's
 * `buildActorContext` takes a list where `'*'` means owner-level access, plus the organization.
 */
export function toMembershipSnapshot(
  organizationId: OrganizationId,
  membership: ResolvedMembership,
): MembershipSnapshot {
  return {
    organizationId,
    roleKey: membership.roleKey,
    permissions: membership.permissions === '*' ? ['*'] : membership.permissions,
    branchIds:
      membership.branchIds === null
        ? null
        : membership.branchIds.map((branchId) => asId<'BranchId'>(branchId) satisfies BranchId),
    status: membership.status,
  };
}
