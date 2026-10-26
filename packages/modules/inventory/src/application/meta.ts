import { type AnyDomainEvent, type EventEnvelope } from '@pravah/events';
import { type ActorContext, type Clock } from '@pravah/kernel';
import { type OperationMeta } from '../domain/operations';

/** A member's operation: actor and correlation from the session context. */
export function metaFromContext(ctx: ActorContext): OperationMeta {
  return {
    actorId: ctx.actorId,
    correlationId: ctx.correlationId,
    causationId: null,
    now: ctx.clock.now(),
  };
}

/**
 * An operation the event worker runs: no actor (the SQL functions treat a call without a JWT as
 * the service), the triggering event as the cause and its correlation carried forward.
 */
export function metaFromEvent(event: AnyDomainEvent | EventEnvelope, clock: Clock): OperationMeta {
  return {
    actorId: null,
    correlationId: event.correlationId,
    causationId: event.id,
    now: clock.now(),
  };
}
