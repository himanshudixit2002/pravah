import { err, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { type AcceptInviteOutput } from '../contracts/dtos';
import { AcceptInviteInputSchema, type AcceptInviteInput } from '../contracts/inputs';
import { type OrganizationsDeps } from './deps';
import { toMemberDto } from './dto';
import { publishFrom } from './events';
import { parseInput } from './validate';

/**
 * The signed-in user redeems an invite token. The repository (foundation `accept_invite`) checks
 * that the token is pending, unexpired and addressed to the user's email or phone, then creates
 * or reactivates the membership. Publishes `MemberJoined`.
 */
export class AcceptInviteUseCase {
  constructor(
    private readonly deps: Pick<OrganizationsDeps, 'invites' | 'roles' | 'publisher' | 'ids'>,
  ) {}

  async execute(input: AcceptInviteInput, ctx: ActorContext): AsyncResult<AcceptInviteOutput> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(AcceptInviteInputSchema, input);
    if (!parsed.ok) return parsed;
    const accepted = await this.deps.invites.accept(parsed.value.token, actor.value);
    if (!accepted.ok) return accepted;
    const { organizationId, membership } = accepted.value;
    const role = await this.deps.roles.findById(membership.roleId);
    if (!role.ok) return role;
    if (role.value === null)
      return err(OrganizationErrors.RoleNotFound({ roleId: membership.roleId }));
    await publishFrom(this.deps.publisher, this.deps.ids, ctx, [membership], organizationId);
    return ok({ organizationId, member: toMemberDto(membership, role.value) });
  }
}
