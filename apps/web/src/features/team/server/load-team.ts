import 'server-only';
import { hasPermission, ok } from '@pravah/kernel';
import { type InviteDto, type RoleDto } from '@pravah/organizations';
import { getTranslations } from 'next-intl/server';
import { roleLabelKey } from '@/components/dashboard/roles';
import { combine, requireOrgPermission } from '@/features/company/shared/server';
import { tenantQuery } from '@/server/query';
import { type BranchOption } from '../components/branch-scope-field';
import { assignableRoles, toMemberRows, type MemberRow } from '../members-view';

export interface TeamPageData {
  readonly orgSlug: string;
  readonly members: readonly MemberRow[];
  readonly invites: readonly InviteDto[];
  readonly roles: readonly RoleDto[];
  /** Roles the viewer may assign, with translated labels. */
  readonly roleOptions: readonly { readonly id: string; readonly label: string }[];
  readonly defaultRoleId: string | undefined;
  readonly branches: readonly BranchOption[];
  readonly canManage: boolean;
  readonly timeZone: string;
}

/** The least privileged built-in role most invitations start from. */
const DEFAULT_INVITE_ROLE = 'cashier';

/**
 * The team page for `team.view` members: seats, roles and branches; pending invitations and the
 * actions only for `team.manage`.
 */
export async function loadTeamPage(orgSlug: string): Promise<TeamPageData> {
  const actor = await requireOrgPermission(orgSlug, 'team.view');
  const canManage = hasPermission(actor.ctx, 'team.manage');
  const [data, tRoles] = await Promise.all([
    tenantQuery(orgSlug, async ({ container, ctx }) => {
      const { queries } = container.organizations;
      const [members, roles, branches, invites] = await Promise.all([
        queries.listMembers.execute(ctx),
        queries.listRoles.execute(ctx),
        queries.listBranches.execute(ctx),
        canManage ? queries.listInvites.execute(ctx) : Promise.resolve(ok([])),
      ]);
      return combine({ members, roles, branches, invites });
    }),
    getTranslations('dashboard.roles'),
  ]);
  const actorIsOwner = actor.membership.roleKey === 'owner';
  const roleLabel = (role: RoleDto) => (role.isSystem ? tRoles(roleLabelKey(role.key)) : role.name);
  const roleOptions = assignableRoles(data.roles, actorIsOwner).map((role) => ({
    id: role.id,
    label: roleLabel(role),
  }));
  return {
    orgSlug,
    members: toMemberRows(data.members, {
      roles: data.roles,
      branches: data.branches,
      currentUserId: actor.ctx.actorId,
      ownerUserId: actor.organization.ownerUserId,
    }),
    invites: data.invites,
    roles: data.roles,
    roleOptions,
    defaultRoleId: data.roles.find((role) => role.key === DEFAULT_INVITE_ROLE)?.id,
    branches: data.branches.map((branch) => ({ id: branch.id, name: branch.name })),
    canManage,
    timeZone: actor.organization.timezone,
  };
}
