import { err, ok, type ActorContext, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { guardOwnerChange, type Membership } from '../domain/membership';
import { type Organization } from '../domain/organization';
import { type Role } from '../domain/role';
import { loadOrganization } from './access';
import { type OrganizationsDeps } from './deps';

export interface MemberWithRole {
  readonly organization: Organization;
  readonly membership: Membership;
  readonly role: Role;
}

/** Loads organization + membership + its current role, the trio every team mutation needs. */
export async function loadMember(
  deps: Pick<OrganizationsDeps, 'organizations' | 'memberships' | 'roles'>,
  ctx: ActorContext,
  memberId: string,
): AsyncResult<MemberWithRole> {
  const organization = await loadOrganization(deps.organizations, ctx);
  if (!organization.ok) return organization;
  const membership = await deps.memberships.findById(organization.value.id, memberId);
  if (!membership.ok) return membership;
  if (membership.value === null) return err(OrganizationErrors.MemberNotFound({ memberId }));
  const role = await deps.roles.findById(membership.value.roleId);
  if (!role.ok) return role;
  if (role.value === null)
    return err(OrganizationErrors.RoleNotFound({ roleId: membership.value.roleId }));
  return ok({ organization: organization.value, membership: membership.value, role: role.value });
}

/** Applies the last-owner rule with a fresh owner count. */
export async function guardOwner(
  deps: Pick<OrganizationsDeps, 'memberships'>,
  organizationId: OrganizationId,
  member: MemberWithRole,
  action: 'demote' | 'remove' | 'suspend',
): AsyncResult<void> {
  const owners = await deps.memberships.countActiveOwners(organizationId);
  if (!owners.ok) return owners;
  return guardOwnerChange({
    membership: member.membership,
    holdsOwnerRole: member.role.isOwner,
    activeOwnerCount: owners.value,
    organizationOwnerUserId: member.organization.props.ownerUserId,
    action,
  });
}
