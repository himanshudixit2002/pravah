import {
  CommonErrors,
  err,
  hasPermission,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type WriteMeta } from '../domain/ports';

/** Permission keys this context checks (seeded by the foundation migration). */
export const PERMISSIONS = {
  purchase: 'purchase.manage',
  expense: 'expense.manage',
  ledgerView: 'ledger.view',
  inventoryAdjust: 'inventory.adjust',
} as const;

/** Who may read purchase documents and expenses (the same rule as the RLS policies). */
export const VIEW_PERMISSIONS = {
  purchases: [PERMISSIONS.purchase, PERMISSIONS.ledgerView],
  expenses: [PERMISSIONS.expense, PERMISSIONS.ledgerView],
} as const;

/** Signed in, in an organization, holding the permission. */
export function requireManage(
  ctx: ActorContext,
  permission: string,
): Result<OrganizationId, DomainError> {
  const orgId = requireOrganization(ctx);
  if (!orgId.ok) return orgId;
  const allowed = requirePermission(ctx, permission);
  return allowed.ok ? orgId : allowed;
}

/** Signed in, in an organization, holding at least one of the permissions. */
export function requireAny(
  ctx: ActorContext,
  permissions: readonly string[],
): Result<OrganizationId, DomainError> {
  const orgId = requireOrganization(ctx);
  if (!orgId.ok) return orgId;
  return permissions.some((p) => hasPermission(ctx, p))
    ? orgId
    : err(CommonErrors.Forbidden({ permission: permissions.join(' | ') }));
}

/** The event worker and scheduled jobs: no member, every permission. */
export function isServiceContext(ctx: ActorContext): boolean {
  return ctx.actorId === null && ctx.permissions === '*';
}

export function requireService(ctx: ActorContext): Result<void, DomainError> {
  return isServiceContext(ctx)
    ? ok()
    : err(CommonErrors.Forbidden({ reason: 'scheduled jobs run as the service role' }));
}

export function checkVersion(
  actual: number,
  expected: number,
  record: string,
): Result<void, DomainError> {
  return actual === expected ? ok() : err(CommonErrors.Conflict({ record, actual, expected }));
}

export function writeMeta(ctx: ActorContext, idempotencyKey?: string): WriteMeta {
  return {
    at: ctx.clock.now(),
    actorId: ctx.actorId,
    correlationId: ctx.correlationId,
    idempotencyKey: idempotencyKey ?? null,
  };
}
