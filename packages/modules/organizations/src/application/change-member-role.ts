import { err, ok, requirePermission, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { type MemberDto } from '../contracts/dtos';
import { ChangeMemberRoleInputSchema, type ChangeMemberRoleInput } from '../contracts/inputs';
import { PERMISSIONS, canAssignRole, checkVersion } from './access';
import { type OrganizationsDeps } from './deps';
import { toMemberDto } from './dto';
import { guardOwner, loadMember } from './member-access';
import { parseInput } from './validate';

/** Assigns another role; demoting the last owner is refused here and again in SQL. */
export class ChangeMemberRoleUseCase {
  constructor(
    private readonly deps: Pick<OrganizationsDeps, 'organizations' | 'memberships' | 'roles'>,
  ) {}

  async execute(input: ChangeMemberRoleInput, ctx: ActorContext): AsyncResult<MemberDto> {
    const allowed = requirePermission(ctx, PERMISSIONS.teamManage);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(ChangeMemberRoleInputSchema, input);
    if (!parsed.ok) return parsed;
    const member = await loadMember(this.deps, ctx, parsed.value.memberId);
    if (!member.ok) return member;
    if (parsed.value.expectedVersion !== undefined) {
      const version = checkVersion(
        member.value.membership.props.version,
        parsed.value.expectedVersion,
        'member',
      );
      if (!version.ok) return version;
    }
    const newRole = await this.deps.roles.findById(parsed.value.roleId);
    if (!newRole.ok) return newRole;
    if (newRole.value === null)
      return err(OrganizationErrors.RoleNotFound({ roleId: parsed.value.roleId }));
    const assignable = canAssignRole(ctx, newRole.value, member.value.organization.id);
    if (!assignable.ok) return assignable;
    if (newRole.value.id === member.value.role.id)
      return ok(toMemberDto(member.value.membership, newRole.value));
    if (member.value.role.isOwner && !newRole.value.isOwner) {
      const guarded = await guardOwner(
        this.deps,
        member.value.organization.id,
        member.value,
        'demote',
      );
      if (!guarded.ok) return guarded;
    }
    member.value.membership.changeRole(newRole.value.id);
    const saved = await this.deps.memberships.changeRole(member.value.membership);
    if (!saved.ok) return saved;
    return ok(toMemberDto(saved.value, newRole.value));
  }
}
