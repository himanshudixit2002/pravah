import {
  err,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { type InviteDto } from '../contracts/dtos';
import { RevokeInviteInputSchema, type RevokeInviteInput } from '../contracts/inputs';
import { PERMISSIONS } from './access';
import { type OrganizationsDeps } from './deps';
import { toInviteDto } from './dto';
import { parseInput } from './validate';

/** Withdraws a pending invitation; the link stops working immediately. */
export class RevokeInviteUseCase {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'invites'>) {}

  async execute(input: RevokeInviteInput, ctx: ActorContext): AsyncResult<InviteDto> {
    const allowed = requirePermission(ctx, PERMISSIONS.teamManage);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(RevokeInviteInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.invites.findById(orgId.value, parsed.value.inviteId);
    if (!found.ok) return found;
    if (found.value === null)
      return err(OrganizationErrors.InviteNotFound({ inviteId: parsed.value.inviteId }));
    const revoked = found.value.revoke();
    if (!revoked.ok) return revoked;
    const saved = await this.deps.invites.save(found.value);
    if (!saved.ok) return saved;
    return ok(toInviteDto(saved.value));
  }
}
