import {
  CommonErrors,
  err,
  ok,
  requireActor,
  requirePlatformAdmin,
  type ActorContext,
  type Result,
  type UserId,
} from '@pravah/kernel';

/**
 * A user may act on their own identity; a platform admin may act on anyone's (support cases,
 * always audited by the caller). Returns the user the operation targets.
 */
export function requireSelfOrPlatformAdmin(
  ctx: ActorContext,
  targetUserId: UserId | undefined,
): Result<UserId> {
  const actor = requireActor(ctx);
  if (!actor.ok) return actor;
  if (targetUserId === undefined || targetUserId === actor.value) return ok(actor.value);
  const admin = requirePlatformAdmin(ctx);
  return admin.ok ? ok(targetUserId) : admin;
}

/** Worker use cases run with the service role: a context whose permissions are the wildcard. */
export function requireServiceRole(ctx: ActorContext): Result<void> {
  return ctx.permissions === '*'
    ? ok()
    : err(CommonErrors.Forbidden({ reason: 'service role only' }));
}
