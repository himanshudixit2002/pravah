import {
  err,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
  type BranchId,
} from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { type BranchDto } from '../contracts/dtos';
import { UpdateBranchInputSchema, type UpdateBranchInput } from '../contracts/inputs';
import { PERMISSIONS, checkVersion } from './access';
import { type OrganizationsDeps } from './deps';
import { toBranchDto } from './dto';
import { parseInput } from './validate';

/** Edits a branch's details (not its code or default flag). */
export class UpdateBranchUseCase {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'branches'>) {}

  async execute(input: UpdateBranchInput, ctx: ActorContext): AsyncResult<BranchDto> {
    const allowed = requirePermission(ctx, PERMISSIONS.manage);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdateBranchInputSchema, input);
    if (!parsed.ok) return parsed;
    const { branchId, expectedVersion, ...patch } = parsed.value;
    const found = await this.deps.branches.findById(orgId.value, branchId as BranchId);
    if (!found.ok) return found;
    if (found.value === null) return err(OrganizationErrors.BranchNotFound({ branchId }));
    const version = checkVersion(found.value.props.version, expectedVersion, 'branch');
    if (!version.ok) return version;
    const updated = found.value.update(patch);
    if (!updated.ok) return updated;
    const saved = await this.deps.branches.save(found.value);
    if (!saved.ok) return saved;
    return ok(toBranchDto(saved.value));
  }
}
