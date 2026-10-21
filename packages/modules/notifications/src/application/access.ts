import {
  createActorContext,
  ok,
  requirePermission,
  type ActorContext,
  type Clock,
  type DomainError,
  type Logger,
  type Result,
} from '@pravah/kernel';
import { NOTIFICATION_PERMISSIONS } from '../domain/channels';

/**
 * Worker jobs run as the service role (`permissions: '*'`, no actor). A human may also run them when
 * granted `notification.dispatch`, which is useful for support tooling.
 */
export function requireDispatchAccess(ctx: ActorContext): Result<void, DomainError> {
  if (ctx.permissions === '*') return ok();
  return requirePermission(ctx, NOTIFICATION_PERMISSIONS.dispatch);
}

/** The context event handlers use when they call use cases: service role, no organization. */
export function createSystemContext(
  clock: Clock,
  logger: Logger,
  correlationId = 'notifications-worker',
): ActorContext {
  return createActorContext({ permissions: '*', correlationId, clock, logger });
}
