import { ok, type AsyncResult, type OrganizationId, type UserId } from '@pravah/kernel';
import { type ResolvedMembershipDto } from '../../contracts/dtos';
import { type OrganizationsDeps } from '../deps';

export type ResolvedMembership = ResolvedMembershipDto;

/**
 * `(userId, organizationId) -> { roleKey, permissions, branchIds }`, the input `buildActorContext`
 * needs. Returns `null` for non-members; suspended members resolve with their status so the caller
 * can deny access with a specific message.
 */
export class ResolveMembershipQuery {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'memberships' | 'roles'>) {}

  async execute(
    userId: UserId,
    organizationId: OrganizationId,
  ): AsyncResult<ResolvedMembership | null> {
    const membership = await this.deps.memberships.findByUser(organizationId, userId);
    if (!membership.ok) return membership;
    if (membership.value === null) return ok(null);
    const role = await this.deps.roles.findById(membership.value.roleId);
    if (!role.ok) return role;
    if (role.value === null) return ok(null);
    const set = role.value.permissionSet;
    const p = membership.value.props;
    return ok({
      membershipId: p.id,
      roleKey: role.value.key,
      permissions: set === '*' ? '*' : [...set].sort(),
      branchIds: p.branchIds === null ? null : [...p.branchIds],
      status: p.status,
    });
  }
}

export type ResolveMembership = (
  userId: UserId,
  organizationId: OrganizationId,
) => AsyncResult<ResolvedMembership | null>;

/** Function form for composition roots. */
export function resolveMembership(
  deps: Pick<OrganizationsDeps, 'memberships' | 'roles'>,
): ResolveMembership {
  const query = new ResolveMembershipQuery(deps);
  return (userId, organizationId) => query.execute(userId, organizationId);
}
