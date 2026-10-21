import { type Clock } from './clock';
import { CommonErrors, type DomainError } from './domain-error';
import { type BranchId, type OrganizationId, type UserId } from './ids';
import { type Logger } from './logger';
import { err, ok, type Result } from './result';

/**
 * Who is acting, on which tenant, with which permissions. Built by the composition root from the
 * session and the membership row, then passed to every use case. Permissions are checked here first
 * and again by Row Level Security.
 */
export interface ActorContext {
  readonly organizationId: OrganizationId | null;
  readonly actorId: UserId | null;
  /** `'*'` for owners and the service role. */
  readonly permissions: ReadonlySet<string> | '*';
  /** `null` means every branch. */
  readonly branchIds: readonly BranchId[] | null;
  readonly isPlatformAdmin: boolean;
  readonly correlationId: string;
  readonly clock: Clock;
  readonly logger: Logger;
}

export function hasPermission(ctx: ActorContext, permission: string): boolean {
  return ctx.permissions === '*' || ctx.permissions.has(permission);
}

export function requirePermission(
  ctx: ActorContext,
  permission: string,
): Result<void, DomainError> {
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  if (!hasPermission(ctx, permission)) return err(CommonErrors.Forbidden({ permission }));
  return ok();
}

export function requireOrganization(ctx: ActorContext): Result<OrganizationId, DomainError> {
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  if (ctx.organizationId === null)
    return err(CommonErrors.Forbidden({ reason: 'no organization in context' }));
  return ok(ctx.organizationId);
}

export function requireActor(ctx: ActorContext): Result<UserId, DomainError> {
  return ctx.actorId === null ? err(CommonErrors.Unauthenticated()) : ok(ctx.actorId);
}

export function hasBranchAccess(ctx: ActorContext, branchId: BranchId | null): boolean {
  if (ctx.permissions === '*' || ctx.branchIds === null || branchId === null) return true;
  return ctx.branchIds.includes(branchId);
}

export function requireBranchAccess(
  ctx: ActorContext,
  branchId: BranchId | null,
): Result<void, DomainError> {
  return hasBranchAccess(ctx, branchId) ? ok() : err(CommonErrors.Forbidden({ branchId }));
}

export function requirePlatformAdmin(ctx: ActorContext): Result<void, DomainError> {
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  return ctx.isPlatformAdmin
    ? ok()
    : err(CommonErrors.Forbidden({ reason: 'platform admin only' }));
}

export interface ActorContextInput {
  organizationId?: OrganizationId | null;
  actorId?: UserId | null;
  permissions?: ReadonlySet<string> | '*' | readonly string[];
  branchIds?: readonly BranchId[] | null;
  isPlatformAdmin?: boolean;
  correlationId?: string;
  clock: Clock;
  logger: Logger;
}

/** Builds a context; arrays of permissions are turned into a Set. */
export function createActorContext(input: ActorContextInput): ActorContext {
  const permissions =
    input.permissions === undefined
      ? new Set<string>()
      : Array.isArray(input.permissions)
        ? new Set<string>(input.permissions)
        : (input.permissions as ReadonlySet<string> | '*');
  return {
    organizationId: input.organizationId ?? null,
    actorId: input.actorId ?? null,
    permissions,
    branchIds: input.branchIds ?? null,
    isPlatformAdmin: input.isPlatformAdmin ?? false,
    correlationId: input.correlationId ?? 'no-correlation',
    clock: input.clock,
    logger: input.logger,
  };
}
