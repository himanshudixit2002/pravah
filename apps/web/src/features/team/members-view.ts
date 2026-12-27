import { type BranchDto, type MemberDto, type RoleDto } from '@pravah/organizations';

/**
 * Rows of the team page. Seats carry no names (identity-access keeps profiles private to each
 * user), so a row shows the member's title when set, "You" for the viewer, and a short reference
 * that distinguishes seats.
 */
export interface MemberRow {
  readonly id: string;
  readonly userId: string;
  readonly version: number;
  readonly roleId: string;
  readonly roleKey: string;
  readonly roleName: string;
  readonly isSystemRole: boolean;
  readonly title: string | null;
  readonly reference: string;
  /** `null`: every branch. */
  readonly branchIds: readonly string[] | null;
  readonly branchNames: readonly string[] | null;
  readonly status: MemberDto['status'];
  readonly joinedAt: string;
  readonly isYou: boolean;
  /** The owner of record can be neither removed nor suspended. */
  readonly isOwnerOfRecord: boolean;
}

export interface MemberRowContext {
  readonly roles: readonly RoleDto[];
  readonly branches: readonly Pick<BranchDto, 'id' | 'name'>[];
  readonly currentUserId: string | null;
  readonly ownerUserId: string;
}

const STATUS_ORDER: Readonly<Record<MemberDto['status'], number>> = {
  active: 0,
  invited: 1,
  suspended: 2,
};

/** Owners first, then by status (active, invited, suspended) and the date they joined. */
export function toMemberRows(members: readonly MemberDto[], context: MemberRowContext): MemberRow[] {
  const roles = new Map(context.roles.map((role) => [role.id, role]));
  const branchNames = new Map(context.branches.map((branch) => [branch.id, branch.name]));
  return members
    .map((member): MemberRow => {
      const role = roles.get(member.roleId);
      return {
        id: member.id,
        userId: member.userId,
        version: member.version,
        roleId: member.roleId,
        roleKey: member.roleKey,
        roleName: role?.name ?? member.roleName,
        isSystemRole: role?.isSystem ?? false,
        title: member.title,
        reference: member.userId.slice(0, 8),
        branchIds: member.branchIds,
        branchNames:
          member.branchIds === null
            ? null
            : member.branchIds.map((id) => branchNames.get(id) ?? id.slice(0, 8)),
        status: member.status,
        joinedAt: member.joinedAt,
        isYou: member.userId === context.currentUserId,
        isOwnerOfRecord: member.userId === context.ownerUserId,
      };
    })
    .sort(
      (a, b) =>
        Number(b.isOwnerOfRecord) - Number(a.isOwnerOfRecord) ||
        STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
        a.joinedAt.localeCompare(b.joinedAt),
    );
}

/** Roles a member may hand out: the owner role only by an owner (the use case says so too). */
export function assignableRoles(roles: readonly RoleDto[], actorIsOwner: boolean): RoleDto[] {
  return roles.filter((role) => role.key !== 'owner' || actorIsOwner);
}
