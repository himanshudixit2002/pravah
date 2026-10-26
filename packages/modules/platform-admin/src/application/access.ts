import {
  CommonErrors,
  err,
  ok,
  requirePlatformAdmin,
  type ActorContext,
  type DomainError,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type AdminWriteMeta } from '../domain/ports';

/**
 * Every admin use case starts here: a signed-in platform admin, whose id becomes the actor of the
 * audit entry and the admin action row. RLS and the SQL functions check `app.is_platform_admin()`
 * again.
 */
export function requireAdmin(ctx: ActorContext): Result<UserId, DomainError> {
  const admin = requirePlatformAdmin(ctx);
  if (!admin.ok) return admin;
  // reason: requirePlatformAdmin refuses contexts without an actor, so actorId is set here
  return ctx.actorId === null ? err(CommonErrors.Unauthenticated()) : ok(ctx.actorId);
}

/**
 * The platform's convention for the service role (workers, edge functions, event handlers): a
 * context with every permission and no user. Owners also hold `'*'`, but always with an actor.
 */
export function isServiceContext(ctx: ActorContext): boolean {
  return ctx.actorId === null && ctx.permissions === '*';
}

/** Worker-only use cases (`RecordJobRun`): the service role, never a signed-in user. */
export function requireServiceContext(ctx: ActorContext): Result<void, DomainError> {
  if (isServiceContext(ctx)) return ok();
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  return err(CommonErrors.Forbidden({ reason: 'service role only' }));
}

/** Platform admins or the service role (health reads that a monitor may also poll). */
export function requireAdminOrService(ctx: ActorContext): Result<void, DomainError> {
  if (isServiceContext(ctx)) return ok();
  const admin = requirePlatformAdmin(ctx);
  return admin.ok ? ok() : admin;
}

export function writeMeta(
  ctx: ActorContext,
  adminUserId: UserId,
  auditEventId: string | null = null,
): AdminWriteMeta {
  return { adminUserId, correlationId: ctx.correlationId, at: ctx.clock.now(), auditEventId };
}
