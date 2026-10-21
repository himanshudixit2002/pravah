import {
  CommonErrors,
  createActorContext,
  err,
  hasPermission,
  ok,
  requirePermission,
  type ActorContext,
  type Clock,
  type DomainError,
  type Logger,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';

/** Permission that lets a member change the plan and see platform invoices (seeded by the foundation). */
export const BILLING_MANAGE = 'billing.manage';

/**
 * A context without a user but with every permission is the service role: jobs and event handlers.
 * Owners also hold `'*'`, but always with an actor id.
 */
export function isServiceContext(ctx: ActorContext): boolean {
  return ctx.actorId === null && ctx.permissions === '*';
}

/** Members who may manage billing, platform admins, or the service role. */
export function requireBillingManager(ctx: ActorContext): Result<void, DomainError> {
  if (isServiceContext(ctx) || ctx.isPlatformAdmin) return ok();
  return requirePermission(ctx, BILLING_MANAGE);
}

/** Jobs and event handlers only: the service role or a platform admin. */
export function requireOperator(ctx: ActorContext): Result<void, DomainError> {
  if (isServiceContext(ctx) || ctx.isPlatformAdmin) return ok();
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  return err(CommonErrors.Forbidden({ reason: 'service role or platform admin only' }));
}

/** The organization a command acts on: the explicit one for operators, else the context's. */
export function resolveOrganization(
  ctx: ActorContext,
  explicit: OrganizationId | null | undefined,
): Result<OrganizationId, DomainError> {
  if (explicit !== null && explicit !== undefined) {
    if (ctx.organizationId === explicit || isServiceContext(ctx) || ctx.isPlatformAdmin) {
      return ok(explicit);
    }
    return err(CommonErrors.Forbidden({ reason: 'organization mismatch' }));
  }
  if (ctx.organizationId === null) {
    return err(
      ctx.actorId === null
        ? CommonErrors.Unauthenticated()
        : CommonErrors.Forbidden({ reason: 'no organization in context' }),
    );
  }
  return ok(ctx.organizationId);
}

/** Any active member of the organization (dashboard meters, upgrade prompts, limit reports). */
export function requireMember(ctx: ActorContext): Result<OrganizationId, DomainError> {
  if (ctx.actorId === null && !isServiceContext(ctx)) return err(CommonErrors.Unauthenticated());
  if (ctx.organizationId === null)
    return err(CommonErrors.Forbidden({ reason: 'no organization in context' }));
  return ok(ctx.organizationId);
}

export function canManageBilling(ctx: ActorContext): boolean {
  return isServiceContext(ctx) || ctx.isPlatformAdmin || hasPermission(ctx, BILLING_MANAGE);
}

/** Context for event handlers and jobs acting on behalf of the platform. */
export function systemContext(input: {
  readonly organizationId: OrganizationId | null;
  readonly actorId?: UserId | null;
  readonly correlationId: string;
  readonly clock: Clock;
  readonly logger: Logger;
}): ActorContext {
  return createActorContext({
    organizationId: input.organizationId,
    actorId: input.actorId ?? null,
    permissions: '*',
    correlationId: input.correlationId,
    clock: input.clock,
    logger: input.logger,
  });
}
