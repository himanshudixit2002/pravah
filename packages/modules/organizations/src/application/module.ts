import { type AnyEventHandler } from '@pravah/events';
import { AcceptInviteUseCase } from './accept-invite';
import { CancelClosureUseCase } from './cancel-closure';
import { ChangeMemberRoleUseCase } from './change-member-role';
import { CompleteClosureUseCase } from './complete-closure';
import { CompleteOnboardingStepUseCase } from './complete-onboarding-step';
import { CreateBranchUseCase } from './create-branch';
import { CreateCustomRoleUseCase } from './create-custom-role';
import { CreateOrganizationUseCase } from './create-organization';
import { DeleteCustomRoleUseCase } from './delete-custom-role';
import { type OrganizationsDeps } from './deps';
import { applyVerificationDecisionHandler, markVerifiedHandler } from './handlers/mark-verified';
import { syncPlanCodeHandler } from './handlers/sync-plan-code';
import { InviteMemberUseCase } from './invite-member';
import { MarkSampleDataLoadedUseCase } from './mark-sample-data-loaded';
import { GetOrganizationBySlugQuery, GetOrganizationQuery } from './queries/get-organization';
import { GetPublicProfileQuery } from './queries/get-public-profile';
import { GetOnboardingChecklistQuery, GetSettingsQuery } from './queries/get-settings';
import { ListBranchesQuery } from './queries/list-branches';
import { ListInvitesQuery, ListMembersQuery } from './queries/list-members';
import { ListMyOrganizationsQuery } from './queries/list-my-organizations';
import { ListPermissionsQuery, ListRolesQuery } from './queries/list-roles';
import {
  ResolveMembershipQuery,
  resolveMembership,
  type ResolveMembership,
} from './queries/resolve-membership';
import { RemoveMemberUseCase } from './remove-member';
import { RequestClosureUseCase } from './request-closure';
import { RequestVerificationUseCase } from './request-verification';
import { RevokeInviteUseCase } from './revoke-invite';
import { DeactivateBranchUseCase, ReactivateBranchUseCase } from './set-branch-active';
import { SetMemberBranchesUseCase } from './set-member-branches';
import { ReactivateMemberUseCase, SuspendMemberUseCase } from './set-member-status';
import { UpdateBranchUseCase } from './update-branch';
import { UpdateCustomRoleUseCase } from './update-custom-role';
import { UpdateProfileUseCase } from './update-profile';
import { UpdateSettingsUseCase } from './update-settings';

/** Every use case, query and handler of the context, wired to one set of dependencies. */
export interface OrganizationsModule {
  readonly useCases: {
    readonly createOrganization: CreateOrganizationUseCase;
    readonly updateProfile: UpdateProfileUseCase;
    readonly updateSettings: UpdateSettingsUseCase;
    readonly completeOnboardingStep: CompleteOnboardingStepUseCase;
    readonly markSampleDataLoaded: MarkSampleDataLoadedUseCase;
    readonly createBranch: CreateBranchUseCase;
    readonly updateBranch: UpdateBranchUseCase;
    readonly deactivateBranch: DeactivateBranchUseCase;
    readonly reactivateBranch: ReactivateBranchUseCase;
    readonly inviteMember: InviteMemberUseCase;
    readonly acceptInvite: AcceptInviteUseCase;
    readonly revokeInvite: RevokeInviteUseCase;
    readonly changeMemberRole: ChangeMemberRoleUseCase;
    readonly setMemberBranches: SetMemberBranchesUseCase;
    readonly suspendMember: SuspendMemberUseCase;
    readonly reactivateMember: ReactivateMemberUseCase;
    readonly removeMember: RemoveMemberUseCase;
    readonly createCustomRole: CreateCustomRoleUseCase;
    readonly updateCustomRole: UpdateCustomRoleUseCase;
    readonly deleteCustomRole: DeleteCustomRoleUseCase;
    readonly requestVerification: RequestVerificationUseCase;
    readonly requestClosure: RequestClosureUseCase;
    readonly cancelClosure: CancelClosureUseCase;
    readonly completeClosure: CompleteClosureUseCase;
  };
  readonly queries: {
    readonly getOrganization: GetOrganizationQuery;
    readonly getOrganizationBySlug: GetOrganizationBySlugQuery;
    readonly listMyOrganizations: ListMyOrganizationsQuery;
    readonly listBranches: ListBranchesQuery;
    readonly listMembers: ListMembersQuery;
    readonly listInvites: ListInvitesQuery;
    readonly listRoles: ListRolesQuery;
    readonly listPermissions: ListPermissionsQuery;
    readonly getSettings: GetSettingsQuery;
    readonly getOnboardingChecklist: GetOnboardingChecklistQuery;
    readonly getPublicProfile: GetPublicProfileQuery;
    readonly resolveMembership: ResolveMembershipQuery;
  };
  /** Subscribers to register with the event dispatcher. */
  readonly handlers: readonly AnyEventHandler[];
  /** For `buildActorContext` in identity-access and composition roots. */
  readonly resolveMembership: ResolveMembership;
}

export function createOrganizationsModule(deps: OrganizationsDeps): OrganizationsModule {
  return {
    useCases: {
      createOrganization: new CreateOrganizationUseCase(deps),
      updateProfile: new UpdateProfileUseCase(deps),
      updateSettings: new UpdateSettingsUseCase(deps),
      completeOnboardingStep: new CompleteOnboardingStepUseCase(deps),
      markSampleDataLoaded: new MarkSampleDataLoadedUseCase(deps),
      createBranch: new CreateBranchUseCase(deps),
      updateBranch: new UpdateBranchUseCase(deps),
      deactivateBranch: new DeactivateBranchUseCase(deps),
      reactivateBranch: new ReactivateBranchUseCase(deps),
      inviteMember: new InviteMemberUseCase(deps),
      acceptInvite: new AcceptInviteUseCase(deps),
      revokeInvite: new RevokeInviteUseCase(deps),
      changeMemberRole: new ChangeMemberRoleUseCase(deps),
      setMemberBranches: new SetMemberBranchesUseCase(deps),
      suspendMember: new SuspendMemberUseCase(deps),
      reactivateMember: new ReactivateMemberUseCase(deps),
      removeMember: new RemoveMemberUseCase(deps),
      createCustomRole: new CreateCustomRoleUseCase(deps),
      updateCustomRole: new UpdateCustomRoleUseCase(deps),
      deleteCustomRole: new DeleteCustomRoleUseCase(deps),
      requestVerification: new RequestVerificationUseCase(deps),
      requestClosure: new RequestClosureUseCase(deps),
      cancelClosure: new CancelClosureUseCase(deps),
      completeClosure: new CompleteClosureUseCase(deps),
    },
    queries: {
      getOrganization: new GetOrganizationQuery(deps),
      getOrganizationBySlug: new GetOrganizationBySlugQuery(deps),
      listMyOrganizations: new ListMyOrganizationsQuery(deps),
      listBranches: new ListBranchesQuery(deps),
      listMembers: new ListMembersQuery(deps),
      listInvites: new ListInvitesQuery(deps),
      listRoles: new ListRolesQuery(deps),
      listPermissions: new ListPermissionsQuery(deps),
      getSettings: new GetSettingsQuery(deps),
      getOnboardingChecklist: new GetOnboardingChecklistQuery(deps),
      getPublicProfile: new GetPublicProfileQuery(deps),
      resolveMembership: new ResolveMembershipQuery(deps),
    },
    handlers: [
      markVerifiedHandler(deps),
      applyVerificationDecisionHandler(deps),
      syncPlanCodeHandler(deps),
    ],
    resolveMembership: resolveMembership(deps),
  };
}
