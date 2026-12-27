import {
  CommonErrors,
  createActorContext,
  err,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type Draw } from '../domain/draw/draw';
import { EngagementErrors } from '../domain/errors';
import { type DrawId, type PrizeId } from '../domain/ids';
import { type Prize } from '../domain/prize';
import { type EngagementDeps } from './deps';

/** Permission keys (registered by the foundation migration). */
export const PERMISSIONS = {
  drawManage: 'draw.manage',
  drawRun: 'draw.run',
  giftManage: 'gift.manage',
  loyaltyManage: 'loyalty.manage',
  /** Cashiers redeem points at the counter with the same right as vouchers. */
  redeemPoints: 'voucher.redeem',
  customerView: 'customer.view',
  customerManage: 'customer.manage',
} as const;

/** A member acting on their organization with `permission`. */
export function memberOrganization(
  ctx: ActorContext,
  permission: string,
): Result<OrganizationId, DomainError> {
  const allowed = requirePermission(ctx, permission);
  if (!allowed.ok) return allowed;
  return requireOrganization(ctx);
}

/** Event workers and scheduled jobs: no user, every permission (the service role). */
export function isWorker(ctx: ActorContext): boolean {
  return ctx.actorId === null && ctx.permissions === '*';
}

export function requireWorker(ctx: ActorContext): Result<void, DomainError> {
  return isWorker(ctx) ? ok() : err(CommonErrors.Forbidden({ reason: 'server jobs only' }));
}

/** The context an event handler or job acts with: the tenant of the event, no user. */
export function workerContext(
  deps: Pick<EngagementDeps, 'clock' | 'logger'>,
  organizationId: OrganizationId | null,
  correlationId: string,
): ActorContext {
  return createActorContext({
    organizationId,
    actorId: null,
    permissions: '*',
    clock: deps.clock,
    logger: deps.logger,
    correlationId,
  });
}

export function checkVersion(
  actual: number,
  expected: number | undefined,
  record: string,
): Result<void, DomainError> {
  return expected === undefined || actual === expected
    ? ok()
    : err(CommonErrors.Conflict({ record, actual, expected }));
}

export async function loadDraw(
  deps: Pick<EngagementDeps, 'draws'>,
  organizationId: OrganizationId,
  drawId: DrawId,
): AsyncResult<Draw> {
  const found = await deps.draws.findById(organizationId, drawId);
  if (!found.ok) return found;
  return found.value === null ? err(EngagementErrors.DrawNotFound({ drawId })) : ok(found.value);
}

export async function loadPrize(
  deps: Pick<EngagementDeps, 'prizes'>,
  organizationId: OrganizationId,
  prizeId: PrizeId,
): AsyncResult<Prize> {
  const found = await deps.prizes.findById(organizationId, prizeId);
  if (!found.ok) return found;
  return found.value === null ? err(EngagementErrors.PrizeNotFound({ prizeId })) : ok(found.value);
}

/** The signed-in user's own customer row with the business (`ENGAGEMENT_NOT_A_CUSTOMER` otherwise). */
export async function ownCustomer(
  deps: Pick<EngagementDeps, 'customers'>,
  ctx: ActorContext,
  organizationId: OrganizationId,
): AsyncResult<CustomerId> {
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  const found = await deps.customers.customerForUser(organizationId, ctx.actorId);
  if (!found.ok) return found;
  return found.value === null
    ? err(EngagementErrors.NotACustomer({ organizationId }))
    : ok(found.value);
}

/**
 * A member with `permission` acting for any customer of their organization, or the customer
 * themself (no customer id given, or their own).
 */
export async function memberOrSelf(
  deps: Pick<EngagementDeps, 'customers'>,
  ctx: ActorContext,
  organizationId: OrganizationId,
  permission: string,
  customerId: CustomerId | undefined,
): AsyncResult<{ readonly customerId: CustomerId; readonly asMember: boolean }> {
  const member = ctx.organizationId === organizationId && requirePermission(ctx, permission).ok;
  if (member && customerId !== undefined) return ok({ customerId, asMember: true });
  const own = await ownCustomer(deps, ctx, organizationId);
  if (!own.ok)
    return member
      ? err(CommonErrors.ValidationFailed({ field: 'customerId', reason: 'required' }))
      : own;
  if (customerId !== undefined && customerId !== own.value) {
    return err(CommonErrors.Forbidden({ reason: 'not your customer record' }));
  }
  return ok({ customerId: own.value, asMember: false });
}
