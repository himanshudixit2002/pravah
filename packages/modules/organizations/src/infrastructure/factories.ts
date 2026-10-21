import { type SupabaseClient } from '@supabase/supabase-js';
import { InMemoryEventBus, type EventPublisher } from '@pravah/events';
import {
  CryptoIdGenerator,
  CryptoRandomnessSource,
  systemClock,
  unlimitedEntitlements,
  type Clock,
  type EntitlementService,
  type IdGenerator,
  type RandomnessSource,
} from '@pravah/kernel';
import { type OrganizationsDeps } from '../application/deps';
import { createOrganizationsModule, type OrganizationsModule } from '../application/module';
import {
  InMemoryBranchRepository,
  InMemoryClosureRequestRepository,
  InMemoryInviteRepository,
  InMemoryMembershipRepository,
  InMemoryOnboardingRepository,
  InMemoryOrganizationRepository,
  InMemoryOrganizationsDatabase,
  InMemoryPermissionCatalog,
  InMemoryRoleRepository,
  InMemorySettingsRepository,
  InMemoryVerificationRequestRepository,
} from './in-memory';
import {
  SupabaseBranchRepository,
  SupabaseClosureRequestRepository,
  SupabaseInviteRepository,
  SupabaseMembershipRepository,
  SupabaseOnboardingRepository,
  SupabaseOrganizationRepository,
  SupabasePermissionCatalog,
  SupabaseRoleRepository,
  SupabaseSettingsRepository,
  SupabaseVerificationRequestRepository,
  outboxAppendedBySql,
} from './supabase';

export interface InMemoryOrganizationsOptions {
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly random?: RandomnessSource;
  readonly publisher?: EventPublisher;
  readonly entitlements?: EntitlementService;
}

export interface InMemoryOrganizations {
  readonly db: InMemoryOrganizationsDatabase;
  readonly deps: OrganizationsDeps;
  readonly module: OrganizationsModule;
}

/** Everything wired to in-memory adapters: tests, demos and other modules' test setups. */
export function createInMemoryOrganizations(
  options: InMemoryOrganizationsOptions = {},
): InMemoryOrganizations {
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new CryptoIdGenerator();
  const db = new InMemoryOrganizationsDatabase(ids, clock);
  const deps: OrganizationsDeps = {
    organizations: new InMemoryOrganizationRepository(db),
    settings: new InMemorySettingsRepository(db),
    onboarding: new InMemoryOnboardingRepository(db),
    branches: new InMemoryBranchRepository(db),
    roles: new InMemoryRoleRepository(db),
    memberships: new InMemoryMembershipRepository(db),
    invites: new InMemoryInviteRepository(db),
    permissions: new InMemoryPermissionCatalog(db),
    verifications: new InMemoryVerificationRequestRepository(db),
    closures: new InMemoryClosureRequestRepository(db),
    publisher: options.publisher ?? new InMemoryEventBus(),
    entitlements: options.entitlements ?? unlimitedEntitlements,
    ids,
    random: options.random ?? new CryptoRandomnessSource(),
  };
  return { db, deps, module: createOrganizationsModule(deps) };
}

export interface SupabaseOrganizationsOptions {
  readonly supabase: SupabaseClient;
  readonly entitlements: EntitlementService;
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly random?: RandomnessSource;
  /** Defaults to `outboxAppendedBySql`: the SQL functions already appended the events. */
  readonly publisher?: EventPublisher;
}

/** Dependencies backed by Supabase (RLS client for apps, service-role client for workers). */
export function createSupabaseOrganizationsDeps(
  options: SupabaseOrganizationsOptions,
): OrganizationsDeps {
  const clock = options.clock ?? systemClock;
  return {
    organizations: new SupabaseOrganizationRepository(options.supabase),
    settings: new SupabaseSettingsRepository(options.supabase),
    onboarding: new SupabaseOnboardingRepository(options.supabase),
    branches: new SupabaseBranchRepository(options.supabase),
    roles: new SupabaseRoleRepository(options.supabase),
    memberships: new SupabaseMembershipRepository(options.supabase),
    invites: new SupabaseInviteRepository(options.supabase, clock),
    permissions: new SupabasePermissionCatalog(options.supabase),
    verifications: new SupabaseVerificationRequestRepository(options.supabase),
    closures: new SupabaseClosureRequestRepository(options.supabase),
    publisher: options.publisher ?? outboxAppendedBySql,
    entitlements: options.entitlements,
    ids: options.ids ?? new CryptoIdGenerator(),
    random: options.random ?? new CryptoRandomnessSource(),
  };
}

/** Supabase adapters plus the module in one call, for app composition roots. */
export function createSupabaseOrganizations(options: SupabaseOrganizationsOptions): {
  readonly deps: OrganizationsDeps;
  readonly module: OrganizationsModule;
} {
  const deps = createSupabaseOrganizationsDeps(options);
  return { deps, module: createOrganizationsModule(deps) };
}
