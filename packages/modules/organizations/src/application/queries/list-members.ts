import {
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type InviteDto, type MemberDto } from '../../contracts/dtos';
import { PERMISSIONS } from '../access';
import { type OrganizationsDeps } from '../deps';
import { toInviteDto, toMemberDto } from '../dto';

/** Team page: every seat with its role. */
export class ListMembersQuery {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'memberships' | 'roles'>) {}

  async execute(ctx: ActorContext): AsyncResult<readonly MemberDto[]> {
    const allowed = requirePermission(ctx, PERMISSIONS.teamView);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const [members, roles] = await Promise.all([
      this.deps.memberships.list(orgId.value),
      this.deps.roles.list(orgId.value),
    ]);
    if (!members.ok) return members;
    if (!roles.ok) return roles;
    const byId = new Map(roles.value.map((r) => [r.id, r]));
    const out: MemberDto[] = [];
    for (const m of members.value) {
      const role = byId.get(m.roleId);
      if (role) out.push(toMemberDto(m, role));
    }
    return ok(out);
  }
}

/** Pending invitations (tokens are not included). */
export class ListInvitesQuery {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'invites'>) {}

  async execute(ctx: ActorContext): AsyncResult<readonly InviteDto[]> {
    const allowed = requirePermission(ctx, PERMISSIONS.teamManage);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const list = await this.deps.invites.listPending(orgId.value);
    return list.ok ? ok(list.value.map(toInviteDto)) : list;
  }
}
