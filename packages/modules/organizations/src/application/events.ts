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
  organizationId: string | null = ctx.organizationId,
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

export interface EventSource {
  pullEvents(): PendingEvent[];
}

/** Pulls the events of one or more aggregates and publishes them in one batch. */
export async function publishFrom(
  publisher: EventPublisher,
  ids: IdGenerator,
  ctx: ActorContext,
  sources: readonly EventSource[],
  organizationId?: string | null,
): Promise<void> {
  const pending = sources.flatMap((s) => s.pullEvents());
  if (pending.length === 0) return;
  await publisher.publish(stampEvents(pending, ctx, ids, organizationId));
}
