import { type EventPublisher } from '@pravah/events';
import { type EntitlementService, type IdGenerator, type RandomnessSource } from '@pravah/kernel';
import {
  type BranchRepository,
  type ClosureRequestRepository,
  type InviteRepository,
  type MembershipRepository,
  type OnboardingRepository,
  type OrganizationRepository,
  type PermissionCatalog,
  type RoleRepository,
  type SettingsRepository,
  type VerificationRequestRepository,
} from '../domain/ports';

/**
 * Everything the use cases of this context need. Composition roots build it once with either the
 * in-memory or the Supabase adapters; each use case declares the subset it uses with `Pick`.
 *
 * `publisher`: in production every event-producing write is a SQL function that appends to the
 * outbox inside its own transaction, so the Supabase composition injects `outboxAppendedBySql`
 * (a documented no-op). Tests and demos inject the `InMemoryEventBus`.
 */
export interface OrganizationsDeps {
  readonly organizations: OrganizationRepository;
  readonly settings: SettingsRepository;
  readonly onboarding: OnboardingRepository;
  readonly branches: BranchRepository;
  readonly roles: RoleRepository;
  readonly memberships: MembershipRepository;
  readonly invites: InviteRepository;
  readonly permissions: PermissionCatalog;
  readonly verifications: VerificationRequestRepository;
  readonly closures: ClosureRequestRepository;
  readonly publisher: EventPublisher;
  readonly entitlements: EntitlementService;
  readonly ids: IdGenerator;
  readonly random: RandomnessSource;
}
