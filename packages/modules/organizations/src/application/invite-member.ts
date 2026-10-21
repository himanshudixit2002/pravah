import {
  ensureRemaining,
  err,
  ok,
  requireActor,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
  type BranchId,
} from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { Invite } from '../domain/invite';
import { type InviteDto } from '../contracts/dtos';
import { InviteMemberInputSchema, type InviteMemberInput } from '../contracts/inputs';
import { PERMISSIONS, canAssignRole } from './access';
import { type OrganizationsDeps } from './deps';
import { toInviteDto } from './dto';
import { publishFrom } from './events';
import { parseInput } from './validate';

const TOKEN_BYTES = 24;

export function inviteToken(random: OrganizationsDeps['random']): string {
  return Array.from(random.bytes(TOKEN_BYTES), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Invites a person by email or phone, gated by the plan's `staff` limit. Publishes `MemberInvited`;
 * the notifications module delivers the link. The token is never returned to the caller.
 */
export class InviteMemberUseCase {
  constructor(
    private readonly deps: Pick<
      OrganizationsDeps,
      'invites' | 'roles' | 'branches' | 'entitlements' | 'publisher' | 'ids' | 'random'
    >,
  ) {}

  async execute(input: InviteMemberInput, ctx: ActorContext): AsyncResult<InviteDto> {
    const allowed = requirePermission(ctx, PERMISSIONS.teamManage);
    if (!allowed.ok) return allowed;
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(InviteMemberInputSchema, input);
    if (!parsed.ok) return parsed;
    const remaining = await ensureRemaining(this.deps.entitlements, orgId.value, 'staff');
    if (!remaining.ok) return remaining;
    const role = await this.deps.roles.findById(parsed.value.roleId);
    if (!role.ok) return role;
    if (role.value === null)
      return err(OrganizationErrors.RoleNotFound({ roleId: parsed.value.roleId }));
    const assignable = canAssignRole(ctx, role.value, orgId.value);
    if (!assignable.ok) return assignable;
    const branchIds = parsed.value.branchIds as readonly BranchId[] | null;
    for (const branchId of branchIds ?? []) {
      const branch = await this.deps.branches.findById(orgId.value, branchId);
      if (!branch.ok) return branch;
      if (branch.value === null) return err(OrganizationErrors.BranchNotFound({ branchId }));
    }
    const invite = Invite.create({
      id: this.deps.ids.next(),
      organizationId: orgId.value,
      email: parsed.value.email,
      phone: parsed.value.phone,
      roleId: role.value.id,
      roleKey: role.value.key,
      branchIds,
      token: inviteToken(this.deps.random),
      invitedBy: actor.value,
      now: ctx.clock.now(),
    });
    if (!invite.ok) return invite;
    const pending = await this.deps.invites.hasPendingFor(orgId.value, {
      email: invite.value.props.email,
      phone: invite.value.props.phone,
    });
    if (!pending.ok) return pending;
    if (pending.value) return err(OrganizationErrors.InviteAlreadyPending());
    const created = await this.deps.invites.create(invite.value);
    if (!created.ok) return created;
    await publishFrom(this.deps.publisher, this.deps.ids, ctx, [invite.value]);
    return ok(toInviteDto(created.value));
  }
}
