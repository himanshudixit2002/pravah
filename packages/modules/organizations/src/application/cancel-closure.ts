import {
  err,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { EmptyInputSchema, type EmptyInput } from '../contracts/common';
import { type ClosureRequestDto } from '../contracts/dtos';
import { PERMISSIONS } from './access';
import { type OrganizationsDeps } from './deps';
import { toClosureDto } from './dto';
import { parseInput } from './validate';

/** Withdraws the pending closure request during the grace period. */
export class CancelClosureUseCase {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'closures'>) {}

  async execute(input: EmptyInput, ctx: ActorContext): AsyncResult<ClosureRequestDto> {
    const allowed = requirePermission(ctx, PERMISSIONS.close);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(EmptyInputSchema, input);
    if (!parsed.ok) return parsed;
    const pending = await this.deps.closures.findPending(orgId.value);
    if (!pending.ok) return pending;
    if (pending.value === null) return err(OrganizationErrors.ClosureRequestNotFound());
    const cancelled = pending.value.cancel();
    if (!cancelled.ok) return cancelled;
    const saved = await this.deps.closures.cancel(pending.value);
    if (!saved.ok) return saved;
    return ok(toClosureDto(saved.value));
  }
}
