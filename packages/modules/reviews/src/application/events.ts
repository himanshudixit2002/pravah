import {
  EventCatalog,
  type EventDefinition,
  type EventEnvelope,
  type EventPublisher,
} from '@pravah/events';
import { type ActorContext, type IdGenerator } from '@pravah/kernel';
import { type z } from 'zod';
import { type PendingEvent } from '../domain/pending-event';

/** Stamps id, time, tenant and actor onto the events an aggregate collected. */
export function stampEvents(
  events: readonly PendingEvent[],
  ctx: ActorContext,
  ids: IdGenerator,
  organizationId: string | null,
): EventEnvelope[] {
  const occurredAt = ctx.clock.now();
  return events.map((event) => {
    const definition = EventCatalog[event.name] as EventDefinition<string, z.ZodType>;
    return definition.create(event.payload, {
      id: ids.next(),
      occurredAt,
      organizationId,
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
  });
}

/** Publishes the given pending events in one batch (no-op when there are none). */
export async function publishPending(
  publisher: EventPublisher,
  ids: IdGenerator,
  ctx: ActorContext,
  pending: readonly PendingEvent[],
  organizationId: string | null,
): Promise<void> {
  if (pending.length === 0) return;
  await publisher.publish(stampEvents(pending, ctx, ids, organizationId));
}
