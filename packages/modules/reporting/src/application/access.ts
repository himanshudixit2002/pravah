import {
  CommonErrors,
  asId,
  err,
  ok,
  requireBranchAccess,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { ORGANIZATION_SCOPE, type BranchScope } from '../domain/read-models';

/** Permission keys from the foundation catalog (`report.view`, `report.export`). */
export const PERMISSIONS = {
  view: 'report.view',
  export: 'report.export',
} as const;

/** Checks the permission (again enforced by RLS and the SQL functions) and returns the tenant. */
export function requireReportAccess(
  ctx: ActorContext,
  permission: string = PERMISSIONS.view,
): Result<OrganizationId, DomainError> {
  const allowed = requirePermission(ctx, permission);
  if (!allowed.ok) return allowed;
  return requireOrganization(ctx);
}

/**
 * The rows a dashboard query may cover. An explicit branch must be one the member may see; a
 * member restricted to some branches sees those (plus rows without a branch) but never the
 * organization-level metrics.
 */
export function resolveScope(
  ctx: ActorContext,
  branchId: string | null | undefined,
): Result<BranchScope, DomainError> {
  if (branchId !== null && branchId !== undefined) {
    const branch = asId<'BranchId'>(branchId);
    const access = requireBranchAccess(ctx, branch);
    if (!access.ok) return access;
    return ok({ kind: 'branches', branchIds: [branch], includeUnassigned: false });
  }
  if (ctx.permissions !== '*' && ctx.branchIds !== null) {
    return ok({ kind: 'branches', branchIds: ctx.branchIds, includeUnassigned: true });
  }
  return ok(ORGANIZATION_SCOPE);
}

/** Jobs run with the service context: every permission and no signed-in user. */
export function isServiceContext(ctx: ActorContext): boolean {
  return ctx.permissions === '*' && ctx.actorId === null;
}

export function requireServiceContext(ctx: ActorContext, job: string): Result<void, DomainError> {
  return isServiceContext(ctx)
    ? ok()
    : err(CommonErrors.Forbidden({ reason: `${job} runs in the service context` }));
}
