import {
  CommonErrors,
  createActorContext,
  err,
  hasPermission,
  ok,
  type ActorContext,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { PERMISSIONS } from '../domain/constants';

/**
 * A context without a user but with every permission is the service role: the webhook endpoint,
 * jobs and event handlers. Owners also hold `'*'`, but always with an actor id.
 */
export function isServiceContext(ctx: ActorContext): boolean {
  return ctx.actorId === null && ctx.permissions === '*';
}

/** A member of `organizationId` holding `permission`, or the service role. */
export function requireOrgPermission(
  ctx: ActorContext,
  organizationId: OrganizationId,
  permission: string,
): Result<void, DomainError> {
  if (isServiceContext(ctx)) return ok();
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  if (ctx.organizationId !== organizationId) {
    return err(CommonErrors.Forbidden({ reason: 'organization mismatch' }));
  }
  return hasPermission(ctx, permission) ? ok() : err(CommonErrors.Forbidden({ permission }));
}

/** Collecting and refunding business payments: `payment.record`. */
export function requireCollector(
  ctx: ActorContext,
  organizationId: OrganizationId,
): Result<void, DomainError> {
  return requireOrgPermission(ctx, organizationId, PERMISSIONS.record);
}

/** Collection settings, autopay and platform invoices: `billing.manage` (or a platform admin). */
export function requireBillingManager(
  ctx: ActorContext,
  organizationId: OrganizationId,
): Result<void, DomainError> {
  if (ctx.isPlatformAdmin && ctx.actorId !== null) return ok();
  return requireOrgPermission(ctx, organizationId, PERMISSIONS.manageBilling);
}

/** Reading an organization's payments: `payment.record`, `invoice.view` or `billing.manage`. */
export function canViewPayments(ctx: ActorContext, organizationId: OrganizationId): boolean {
  if (isServiceContext(ctx) || (ctx.isPlatformAdmin && ctx.actorId !== null)) return true;
  if (ctx.actorId === null || ctx.organizationId !== organizationId) return false;
  return (
    hasPermission(ctx, PERMISSIONS.record) ||
    hasPermission(ctx, PERMISSIONS.viewInvoices) ||
    hasPermission(ctx, PERMISSIONS.manageBilling)
  );
}

export function requirePaymentViewer(
  ctx: ActorContext,
  organizationId: OrganizationId,
): Result<void, DomainError> {
  if (canViewPayments(ctx, organizationId)) return ok();
  return err(
    ctx.actorId === null && !isServiceContext(ctx)
      ? CommonErrors.Unauthenticated()
      : CommonErrors.Forbidden({ permission: PERMISSIONS.viewInvoices }),
  );
}

/** Jobs, webhooks and the admin console: the service role or a platform admin. */
export function requireOperator(ctx: ActorContext): Result<void, DomainError> {
  if (isServiceContext(ctx) || (ctx.isPlatformAdmin && ctx.actorId !== null)) return ok();
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  return err(CommonErrors.Forbidden({ reason: 'service role or platform admin only' }));
}

/** The webhook endpoint and event handlers only (never a signed-in user). */
export function requireService(ctx: ActorContext): Result<void, DomainError> {
  return isServiceContext(ctx)
    ? ok()
    : err(CommonErrors.Forbidden({ reason: 'service role only' }));
}

/** Context for handlers and jobs acting for the platform. */
export function systemContext(
  ctx: Pick<ActorContext, 'clock' | 'logger' | 'correlationId'> & {
    readonly organizationId: OrganizationId | null;
  },
): ActorContext {
  return createActorContext({
    organizationId: ctx.organizationId,
    actorId: null,
    permissions: '*',
    correlationId: ctx.correlationId,
    clock: ctx.clock,
    logger: ctx.logger,
  });
}
