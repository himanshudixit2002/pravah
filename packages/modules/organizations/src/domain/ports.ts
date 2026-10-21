import { type AsyncResult, type BranchId, type OrganizationId, type UserId } from '@pravah/kernel';
import { type Address, type Branch, type OpeningHours } from './branch';
import { type ClosureRequest } from './closure-request';
import { type Invite, type UserContact } from './invite';
import { type Membership } from './membership';
import { type OnboardingChecklist } from './onboarding';
import { type Organization, type OrganizationContact } from './organization';
import { type OrganizationStatus } from './organization-status';
import { type PermissionDefinition, type Role } from './role';
import {
  type DeliverySettings,
  type OrganizationSettings,
  type SettingsSection,
  type SettingsSections,
} from './settings';
import { type VerificationRequest } from './verification-request';

/**
 * Everything needed to create a tenant atomically (organization + default branch + owner membership
 * + settings + onboarding checklist). Ids are assigned by the adapter because the Supabase adapter
 * wraps the foundation's `create_organization` function, which generates them.
 */
export interface OrganizationDraft {
  readonly slug: string;
  readonly displayName: string;
  readonly legalName: string;
  readonly planCode: string;
  readonly businessType: string;
  readonly categoryKeys: readonly string[];
  readonly timezone: string;
  readonly stateCode: string | null;
  readonly ownerUserId: UserId;
  readonly settings: SettingsSections;
  readonly onboardingStepKeys: readonly string[];
}

export interface OrganizationCreation {
  readonly organization: Organization;
  readonly defaultBranch: Branch;
}

/** One row of the organization switcher. */
export interface OrganizationSummary {
  readonly organizationId: OrganizationId;
  readonly slug: string;
  readonly displayName: string;
  readonly logoFileId: string | null;
  readonly status: OrganizationStatus;
  readonly planCode: string;
  readonly roleKey: string;
  readonly membershipId: string;
}

export interface PublicBranch {
  readonly id: BranchId;
  readonly name: string;
  readonly code: string;
  readonly address: Address;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly phone: string | null;
  readonly openingHours: OpeningHours;
}

/** The subset of an organization safe to show to anyone (marketplace storefront header). */
export interface PublicProfile {
  readonly id: OrganizationId;
  readonly slug: string;
  readonly displayName: string;
  readonly story: string | null;
  readonly businessType: string;
  readonly categoryKeys: readonly string[];
  readonly logoFileId: string | null;
  readonly brandColor: string | null;
  readonly contact: OrganizationContact;
  readonly isVerified: boolean;
  readonly timezone: string;
  readonly delivery: DeliverySettings;
  readonly branches: readonly PublicBranch[];
}

export interface OrganizationRepository {
  create(draft: OrganizationDraft): AsyncResult<OrganizationCreation>;
  findById(id: OrganizationId): AsyncResult<Organization | null>;
  findBySlug(slug: string): AsyncResult<Organization | null>;
  slugExists(slug: string): AsyncResult<boolean>;
  /**
   * Optimistic concurrency on `version`; returns the stored aggregate with the bumped version.
   * Profile fields only: status, plan, verification, owner and slug never travel through `save`.
   */
  save(organization: Organization): AsyncResult<Organization>;
  /**
   * Worker side (consumed `OrganizationVerified` / approved `VerificationDecided`): stamps
   * `verified_at`. The first stamp wins, so redelivery is harmless. Supabase: `org_set_verified`
   * (service role only).
   */
  markVerified(id: OrganizationId, at: Date): AsyncResult<Organization>;
  /** Worker side (consumed `SubscriptionChanged`): mirrors the plan into `plan_code` (`org_set_plan_code`). */
  setPlanCode(id: OrganizationId, planCode: string): AsyncResult<Organization>;
  listForUser(userId: UserId): AsyncResult<readonly OrganizationSummary[]>;
  getPublicProfile(slug: string): AsyncResult<PublicProfile | null>;
}

export interface SettingsRepository {
  /** `null` when no row exists yet (organizations created before this module shipped). */
  get(organizationId: OrganizationId): AsyncResult<OrganizationSettings | null>;
  /**
   * Replaces one section under optimistic concurrency. `defaults` seeds the row when it does not
   * exist yet (then `expectedVersion` must be 0). Tax, fiscal and locale sections are written through
   * to the organization row so other modules read consistent values.
   */
  updateSection<S extends SettingsSection>(
    organizationId: OrganizationId,
    section: S,
    value: SettingsSections[S],
    expectedVersion: number,
    defaults: SettingsSections,
  ): AsyncResult<OrganizationSettings>;
  markSampleDataLoaded(
    organizationId: OrganizationId,
    at: Date,
    defaults: SettingsSections,
  ): AsyncResult<OrganizationSettings>;
}

export interface OnboardingStepCompletion {
  readonly checklist: OnboardingChecklist;
  /** True when this completion moved the organization from `onboarding` to `active`. */
  readonly activated: boolean;
}

export interface OnboardingRepository {
  get(organizationId: OrganizationId): AsyncResult<OnboardingChecklist>;
  /**
   * Upserts the step and activates the organization once every required step is done (atomic).
   * The adapter owns the step catalogue and the required list (`ONBOARDING_STEPS` in memory,
   * `app.org_required_onboarding_steps()` in SQL), so a caller can never shorten the gate; unknown
   * keys fail with `OnboardingStepUnknown`. `at` is the completion time the in-memory adapter
   * records; SQL stamps its own transaction time.
   */
  completeStep(
    organizationId: OrganizationId,
    stepKey: string,
    data: Readonly<Record<string, unknown>>,
    at: Date,
  ): AsyncResult<OnboardingStepCompletion>;
}

export interface BranchRepository {
  findById(organizationId: OrganizationId, id: BranchId): AsyncResult<Branch | null>;
  list(
    organizationId: OrganizationId,
    options?: { includeInactive?: boolean },
  ): AsyncResult<readonly Branch[]>;
  countActive(organizationId: OrganizationId): AsyncResult<number>;
  create(branch: Branch): AsyncResult<Branch>;
  save(branch: Branch): AsyncResult<Branch>;
}

export interface RoleRepository {
  findById(id: string): AsyncResult<Role | null>;
  findByKey(organizationId: OrganizationId, key: string): AsyncResult<Role | null>;
  /** System roles plus the organization's custom roles. */
  list(organizationId: OrganizationId): AsyncResult<readonly Role[]>;
  create(role: Role): AsyncResult<Role>;
  save(role: Role): AsyncResult<Role>;
  /** Fails with `RoleInUse` while members or pending invites reference the role. */
  delete(organizationId: OrganizationId, roleId: string): AsyncResult<void>;
}

export interface MembershipRepository {
  findById(organizationId: OrganizationId, id: string): AsyncResult<Membership | null>;
  findByUser(organizationId: OrganizationId, userId: UserId): AsyncResult<Membership | null>;
  list(organizationId: OrganizationId): AsyncResult<readonly Membership[]>;
  countActive(organizationId: OrganizationId): AsyncResult<number>;
  countActiveOwners(organizationId: OrganizationId): AsyncResult<number>;
  /** Role change goes through the SQL function that re-checks the last-owner rule. */
  changeRole(membership: Membership): AsyncResult<Membership>;
  /** Branch scope, title and status changes. */
  save(membership: Membership): AsyncResult<Membership>;
  /** Deletes the row; the SQL function re-checks owner rules and appends `MemberRemoved`. */
  remove(membership: Membership): AsyncResult<void>;
}

export interface AcceptedInvite {
  readonly organizationId: OrganizationId;
  readonly membership: Membership;
  readonly roleKey: string;
}

export interface InviteRepository {
  create(invite: Invite): AsyncResult<Invite>;
  findById(organizationId: OrganizationId, id: string): AsyncResult<Invite | null>;
  findByToken(token: string): AsyncResult<Invite | null>;
  listPending(organizationId: OrganizationId): AsyncResult<readonly Invite[]>;
  hasPendingFor(organizationId: OrganizationId, contact: UserContact): AsyncResult<boolean>;
  /** Atomic accept: validates the token against the user's contact, upserts the membership. */
  accept(token: string, userId: UserId): AsyncResult<AcceptedInvite>;
  save(invite: Invite): AsyncResult<Invite>;
}

/** Read-only view of `public.permissions`. */
export interface PermissionCatalog {
  list(): AsyncResult<readonly PermissionDefinition[]>;
  keys(): AsyncResult<ReadonlySet<string>>;
}

export interface VerificationRequestRepository {
  create(request: VerificationRequest): AsyncResult<VerificationRequest>;
  findById(id: string): AsyncResult<VerificationRequest | null>;
  findPending(organizationId: OrganizationId): AsyncResult<VerificationRequest | null>;
  list(organizationId: OrganizationId): AsyncResult<readonly VerificationRequest[]>;
}

export interface ClosureRequestRepository {
  create(request: ClosureRequest): AsyncResult<ClosureRequest>;
  findById(id: string): AsyncResult<ClosureRequest | null>;
  findPending(organizationId: OrganizationId): AsyncResult<ClosureRequest | null>;
  /** Completion also closes the organization; cancellation clears `closure_requested_at` (atomic). */
  complete(request: ClosureRequest): AsyncResult<ClosureRequest>;
  cancel(request: ClosureRequest): AsyncResult<ClosureRequest>;
}
