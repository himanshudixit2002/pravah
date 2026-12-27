import {
  CommonErrors,
  asId,
  createActorContext,
  err,
  hasPermission,
  ok,
  requireBranchAccess,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type Clock,
  type DomainError,
  type Logger,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';

/** Permission keys this context checks (seeded by the foundation migration; no new keys). */
export const PERMISSIONS = {
  view: 'invoice.view',
  create: 'invoice.create',
  issue: 'invoice.issue',
  void: 'invoice.void',
  payment: 'payment.record',
  pos: 'pos.use',
  quotation: 'quotation.manage',
} as const;

/**
 * The event worker and the scheduled jobs act with a system context: no actor, every permission,
 * one organization (or none for jobs that sweep every tenant). Only composition roots build it.
 */
export function isSystem(ctx: ActorContext): boolean {
  return ctx.actorId === null && ctx.permissions === '*';
}

export function systemContext(input: {
  organizationId: OrganizationId | null;
  correlationId: string;
  clock: Clock;
  logger: Logger;
}): ActorContext {
  return createActorContext({ ...input, actorId: null, permissions: '*' });
}

/** Jobs that sweep every organization: the system context or a platform admin. */
export function requireSystem(ctx: ActorContext): Result<void, DomainError> {
  return isSystem(ctx) || ctx.isPlatformAdmin
    ? ok()
    : err(CommonErrors.Forbidden({ reason: 'scheduled job: system or platform admin only' }));
}

/** Signed in (or the system), in an organization, holding `permission`. */
export function requireMember(ctx: ActorContext, permission: string): Result<OrganizationId, DomainError> {
  if (isSystem(ctx) && ctx.organizationId !== null) return ok(ctx.organizationId);
  const allowed = requirePermission(ctx, permission);
  if (!allowed.ok) return allowed;
  return requireOrganization(ctx);
}

/** Signed in, in an organization, holding at least one of `permissions`. */
export function requireAnyMember(
  ctx: ActorContext,
  permissions: readonly string[],
): Result<OrganizationId, DomainError> {
  if (isSystem(ctx) && ctx.organizationId !== null) return ok(ctx.organizationId);
  const orgId = requireOrganization(ctx);
  if (!orgId.ok) return orgId;
  return permissions.some((p) => hasPermission(ctx, p))
    ? orgId
    : err(CommonErrors.Forbidden({ permission: permissions.join(' | ') }));
}

/** A branch-scoped member may act only on documents of their branches. */
export function requireBranch(ctx: ActorContext, branchId: string | null): Result<void, DomainError> {
  return requireBranchAccess(ctx, branchId === null ? null : asId<'BranchId'>(branchId));
}

export function checkVersion(actual: number, expected: number, record: string): Result<void, DomainError> {
  return actual === expected ? ok() : err(CommonErrors.Conflict({ record, actual, expected }));
}
