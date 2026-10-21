import {
  hasBranchAccess,
  ok,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type BranchDto } from '../../contracts/dtos';
import { type OrganizationsDeps } from '../deps';
import { toBranchDto } from '../dto';

/** Branches visible to the actor: branch-scoped members see only their own. */
export class ListBranchesQuery {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'branches'>) {}

  async execute(
    ctx: ActorContext,
    options: { includeInactive?: boolean } = {},
  ): AsyncResult<readonly BranchDto[]> {
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const list = await this.deps.branches.list(orgId.value, {
      includeInactive: options.includeInactive ?? false,
    });
    if (!list.ok) return list;
    return ok(list.value.filter((b) => hasBranchAccess(ctx, b.id)).map(toBranchDto));
  }
}
