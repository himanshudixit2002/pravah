import {
  CommonErrors,
  err,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type Clock,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type WriteMeta } from '../domain/ports';

/** Signed-in member of the context's organization holding `permission`. */
export function requireMember(ctx: ActorContext, permission: string): Result<OrganizationId, DomainError> {
  const allowed = requirePermission(ctx, permission);
  if (!allowed.ok) return allowed;
  return requireOrganization(ctx);
}

/**
 * Any of several permissions (cashiers redeem with `voucher.redeem` and read campaigns through it;
 * reviewers read with `claim.review`).
 */
export function requireAnyPermission(
  ctx: ActorContext,
  permissions: readonly string[],
): Result<OrganizationId, DomainError> {
  for (const permission of permissions) {
    const member = requireMember(ctx, permission);
    if (member.ok) return member;
  }
  return ctx.actorId === null
    ? err(CommonErrors.Unauthenticated())
    : err(CommonErrors.Forbidden({ permissions }));
}

/**
 * The service role (event worker, scheduled jobs): no actor, every permission. The convention the
 * files, billing and accounting modules use; Supabase grants the matching SQL functions to
 * `service_role` only.
 */
export function isServiceContext(ctx: ActorContext): boolean {
  return ctx.actorId === null && ctx.permissions === '*';
}

export function requireService(ctx: ActorContext): Result<void, DomainError> {
  return isServiceContext(ctx) ? ok() : err(CommonErrors.Forbidden({ reason: 'service role only' }));
}

export function metaOf(ctx: ActorContext): WriteMeta {
  return { actorId: ctx.actorId, correlationId: ctx.correlationId, at: ctx.clock.now() };
}

/** Metadata for writes made by event handlers (the worker has no user). */
export function systemMeta(clock: Clock, correlationId: string): WriteMeta {
  return { actorId: null, correlationId, at: clock.now() };
}

export function checkVersion(actual: number, expected: number, record: string): Result<void, DomainError> {
  return actual === expected ? ok() : err(CommonErrors.Conflict({ record, actual, expected }));
}
