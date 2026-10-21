import {
  ensureRemaining,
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
import { BranchRefInputSchema, type BranchRefInput } from '../contracts/inputs';
import { PERMISSIONS, checkVersion } from './access';
import { type OrganizationsDeps } from './deps';
import { toBranchDto } from './dto';
import { parseInput } from './validate';

type BranchStateDeps = Pick<OrganizationsDeps, 'branches' | 'entitlements'>;

async function setActive(
  deps: BranchStateDeps,
  input: BranchRefInput,
  ctx: ActorContext,
  active: boolean,
): AsyncResult<BranchDto> {
  const allowed = requirePermission(ctx, PERMISSIONS.manage);
  if (!allowed.ok) return allowed;
  const orgId = requireOrganization(ctx);
  if (!orgId.ok) return orgId;
  const parsed = parseInput(BranchRefInputSchema, input);
  if (!parsed.ok) return parsed;
  const found = await deps.branches.findById(orgId.value, parsed.value.branchId as BranchId);
  if (!found.ok) return found;
  if (found.value === null)
    return err(OrganizationErrors.BranchNotFound({ branchId: parsed.value.branchId }));
  const version = checkVersion(found.value.props.version, parsed.value.expectedVersion, 'branch');
  if (!version.ok) return version;
  if (active && !found.value.props.isActive) {
    // Reactivating adds an active location, so it counts against the plan like creating one.
    const remaining = await ensureRemaining(deps.entitlements, orgId.value, 'locations');
    if (!remaining.ok) return remaining;
  }
  const changed = active ? found.value.reactivate() : found.value.deactivate();
  if (!changed.ok) return changed;
  const saved = await deps.branches.save(found.value);
  if (!saved.ok) return saved;
  return ok(toBranchDto(saved.value));
}

/** Hides a branch from pickers and the storefront; the default branch cannot be deactivated. */
export class DeactivateBranchUseCase {
  constructor(private readonly deps: BranchStateDeps) {}

  execute(input: BranchRefInput, ctx: ActorContext): AsyncResult<BranchDto> {
    return setActive(this.deps, input, ctx, false);
  }
}

/** Brings a branch back; gated by the plan's `locations` limit like `CreateBranch`. */
export class ReactivateBranchUseCase {
  constructor(private readonly deps: BranchStateDeps) {}

  execute(input: BranchRefInput, ctx: ActorContext): AsyncResult<BranchDto> {
    return setActive(this.deps, input, ctx, true);
  }
}
