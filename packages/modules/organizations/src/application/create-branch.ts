import {
  ensureRemaining,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { Branch } from '../domain/branch';
import { type BranchDto } from '../contracts/dtos';
import { CreateBranchInputSchema, type CreateBranchInput } from '../contracts/inputs';
import { PERMISSIONS } from './access';
import { type OrganizationsDeps } from './deps';
import { toBranchDto } from './dto';
import { publishFrom } from './events';
import { parseInput } from './validate';

/** Adds a location, gated by the plan's `locations` limit. Publishes `BranchCreated`. */
export class CreateBranchUseCase {
  constructor(
    private readonly deps: Pick<
      OrganizationsDeps,
      'branches' | 'entitlements' | 'publisher' | 'ids'
    >,
  ) {}

  async execute(input: CreateBranchInput, ctx: ActorContext): AsyncResult<BranchDto> {
    const allowed = requirePermission(ctx, PERMISSIONS.manage);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateBranchInputSchema, input);
    if (!parsed.ok) return parsed;
    const remaining = await ensureRemaining(this.deps.entitlements, orgId.value, 'locations');
    if (!remaining.ok) return remaining;
    const branch = Branch.create({
      id: this.deps.ids.next<'BranchId'>(),
      organizationId: orgId.value,
      now: ctx.clock.now(),
      ...parsed.value,
    });
    if (!branch.ok) return branch;
    const created = await this.deps.branches.create(branch.value);
    if (!created.ok) return created;
    await publishFrom(this.deps.publisher, this.deps.ids, ctx, [branch.value]);
    return ok(toBranchDto(created.value));
  }
}
