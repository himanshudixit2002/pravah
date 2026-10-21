/**
 * @pravah/organizations public API. Other modules import only from this file.
 * Organizations (tenants), branches, memberships, roles, permission catalog, settings, invites.
 */
export const MODULE_NAME = 'organizations' as const;

// Domain
export { OrganizationErrors, type OrganizationErrorCode } from './domain/errors';
export {
  defineStateMachine,
  type StateMachine,
  type TransitionTable,
} from './domain/state-machine';
export { type PendingEvent } from './domain/pending-event';
export {
  RESERVED_SLUGS,
  SLUG_MAX_LENGTH,
  SLUG_MIN_LENGTH,
  SLUG_PATTERN,
  Slug,
} from './domain/slug';
export {
  ORGANIZATION_EVENTS,
  ORGANIZATION_STATUSES,
  organizationStatusMachine,
  type OrganizationEvent,
  type OrganizationStatus,
} from './domain/organization-status';
export {
  EMPTY_CONTACT,
  Organization,
  validateCategoryKeys,
  type NewOrganization,
  type OrganizationContact,
  type OrganizationContactPatch,
  type OrganizationProfilePatch,
  type OrganizationProps,
} from './domain/organization';
export {
  Branch,
  EMPTY_ADDRESS,
  EMPTY_OPENING_HOURS,
  validateOpeningHours,
  type Address,
  type BranchPatch,
  type BranchProps,
  type NewBranch,
  type OpeningHours,
  type TimeRange,
} from './domain/branch';
export {
  MAX_ROLE_PERMISSIONS,
  OWNER_ROLE_KEY,
  Role,
  SYSTEM_ROLE_KEYS,
  WILDCARD_PERMISSION,
  isSystemRoleKey,
  validatePermissionKeys,
  type CustomRolePatch,
  type NewCustomRole,
  type PermissionDefinition,
  type RoleProps,
  type SystemRoleKey,
} from './domain/role';
export {
  MEMBERSHIP_STATUSES,
  Membership,
  guardOwnerChange,
  membershipStatusMachine,
  type MembershipEvent,
  type MembershipProps,
  type MembershipStatus,
  type NewMembership,
} from './domain/membership';
export {
  INVITE_STATUSES,
  INVITE_VALIDITY_DAYS,
  Invite,
  inviteStatusMachine,
  type InviteEvent,
  type InviteProps,
  type InviteStatus,
  type NewInvite,
  type UserContact,
} from './domain/invite';
export {
  DELIVERY_MODES,
  DIGEST_FREQUENCIES,
  DOCUMENT_SERIES_KEYS,
  OrganizationSettings,
  SETTINGS_COLUMNS,
  SETTINGS_SECTIONS,
  TAX_ROUNDING_MODES,
  defaultDocumentSeries,
  defaultSections,
  isSettingsSection,
  type DeliveryMode,
  type DeliverySettings,
  type DigestFrequency,
  type DocumentSeriesKey,
  type DocumentSeriesSettings,
  type FiscalSettings,
  type LocaleSettings,
  type NotificationChannels,
  type NotificationPrefs,
  type OrganizationSettingsProps,
  type PaymentTermsSettings,
  type SeriesFormat,
  type SettingsDefaultsInput,
  type SettingsSection,
  type SettingsSections,
  type TaxRoundingMode,
  type TaxSettings,
  type TemplateSettings,
} from './domain/settings';
export { validateSection } from './domain/settings-validation';
export {
  ONBOARDING_STEPS,
  ONBOARDING_STEP_KEYS,
  OnboardingChecklist,
  REQUIRED_ONBOARDING_STEP_KEYS,
  isOnboardingStepKey,
  type OnboardingProgress,
  type OnboardingStep,
  type OnboardingStepDefinition,
} from './domain/onboarding';
export {
  VERIFICATION_STATUSES,
  VerificationRequest,
  verificationStatusMachine,
  type NewVerificationRequest,
  type VerificationDecision,
  type VerificationRequestProps,
  type VerificationStatus,
} from './domain/verification-request';
export {
  CLOSURE_GRACE_DAYS,
  CLOSURE_STATUSES,
  ClosureRequest,
  closureStatusMachine,
  type ClosureEvent,
  type ClosureRequestProps,
  type ClosureStatus,
  type NewClosureRequest,
} from './domain/closure-request';
export * from './domain/ports';

// Contracts
export * from './contracts/common';
export * from './contracts/settings';
export * from './contracts/inputs';
export * from './contracts/dtos';

// Application
export { type OrganizationsDeps } from './application/deps';
export { createOrganizationsModule, type OrganizationsModule } from './application/module';
export { PERMISSIONS } from './application/access';
export { stampEvents, publishFrom } from './application/events';
export { CreateOrganizationUseCase } from './application/create-organization';
export { UpdateProfileUseCase } from './application/update-profile';
export { UpdateSettingsUseCase } from './application/update-settings';
export { CompleteOnboardingStepUseCase } from './application/complete-onboarding-step';
export { MarkSampleDataLoadedUseCase } from './application/mark-sample-data-loaded';
export { CreateBranchUseCase } from './application/create-branch';
export { UpdateBranchUseCase } from './application/update-branch';
export { DeactivateBranchUseCase, ReactivateBranchUseCase } from './application/set-branch-active';
export { InviteMemberUseCase, inviteToken } from './application/invite-member';
export { AcceptInviteUseCase } from './application/accept-invite';
export { RevokeInviteUseCase } from './application/revoke-invite';
export { ChangeMemberRoleUseCase } from './application/change-member-role';
export { SetMemberBranchesUseCase } from './application/set-member-branches';
export { ReactivateMemberUseCase, SuspendMemberUseCase } from './application/set-member-status';
export { RemoveMemberUseCase } from './application/remove-member';
export { CreateCustomRoleUseCase } from './application/create-custom-role';
export { UpdateCustomRoleUseCase } from './application/update-custom-role';
export { DeleteCustomRoleUseCase } from './application/delete-custom-role';
export { RequestVerificationUseCase } from './application/request-verification';
export { RequestClosureUseCase } from './application/request-closure';
export { CancelClosureUseCase } from './application/cancel-closure';
export { CompleteClosureUseCase } from './application/complete-closure';
export {
  GetOrganizationBySlugQuery,
  GetOrganizationQuery,
} from './application/queries/get-organization';
export { ListMyOrganizationsQuery } from './application/queries/list-my-organizations';
export { ListBranchesQuery } from './application/queries/list-branches';
export { ListInvitesQuery, ListMembersQuery } from './application/queries/list-members';
export { ListPermissionsQuery, ListRolesQuery } from './application/queries/list-roles';
export { GetOnboardingChecklistQuery, GetSettingsQuery } from './application/queries/get-settings';
export { GetPublicProfileQuery } from './application/queries/get-public-profile';
export {
  ResolveMembershipQuery,
  resolveMembership,
  type ResolveMembership,
  type ResolvedMembership,
} from './application/queries/resolve-membership';
export {
  applyVerificationDecisionHandler,
  markVerifiedHandler,
} from './application/handlers/mark-verified';
export { syncPlanCodeHandler } from './application/handlers/sync-plan-code';
export {
  toBranchDto,
  toChecklistDto,
  toClosureDto,
  toInviteDto,
  toMemberDto,
  toOrganizationDto,
  toPermissionDto,
  toPublicProfileDto,
  toRoleDto,
  toSettingsDto,
  toSummaryDto,
  toVerificationDto,
} from './application/dto';

// Infrastructure
export * from './infrastructure/in-memory';
export * from './infrastructure/supabase';
export {
  createInMemoryOrganizations,
  createSupabaseOrganizations,
  createSupabaseOrganizationsDeps,
  type InMemoryOrganizations,
  type InMemoryOrganizationsOptions,
  type SupabaseOrganizationsOptions,
} from './infrastructure/factories';
export { organizationRepositoryContract } from './infrastructure/__contracts__/organization-repository.contract';
export { membershipRepositoryContract } from './infrastructure/__contracts__/membership-repository.contract';
export { roleRepositoryContract } from './infrastructure/__contracts__/role-repository.contract';
export { settingsRepositoryContract } from './infrastructure/__contracts__/settings-repository.contract';
export { inviteRepositoryContract } from './infrastructure/__contracts__/invite-repository.contract';
export {
  FakeEntitlementService,
  createOrganizationsTestKit,
  type OrganizationsTestKit,
  type SeededOrganization,
} from './infrastructure/test-kit';
