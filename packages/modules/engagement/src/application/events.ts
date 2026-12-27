import {
  EventCatalog,
  type EventDefinition,
  type EventEnvelope,
  type EventPublisher,
} from '@pravah/events';
import { type ActorContext, type IdGenerator } from '@pravah/kernel';
import { type z } from 'zod';
import { type PendingEvent } from '../domain/pending-event';

/** Stamps id, time, tenant and actor onto the events aggregates collected. */
export function stampEvents(
  events: readonly PendingEvent[],
  ctx: ActorContext,
  ids: IdGenerator,
): EventEnvelope[] {
  const occurredAt = ctx.clock.now();
  return events.map((event) => {
    const definition = EventCatalog[event.name] as EventDefinition<string, z.ZodType>;
    const payload = event.payload as { readonly organizationId?: unknown };
    const organizationId =
      typeof payload.organizationId === 'string' ? payload.organizationId : ctx.organizationId;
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

/** Pulls the events of the given aggregates (skipping `null`) and publishes them in one batch. */
export async function publishFrom(
  deps: { readonly publisher: EventPublisher; readonly ids: IdGenerator },
  ctx: ActorContext,
  sources: readonly (EventSource | null | undefined)[],
): Promise<void> {
  const pending = sources.flatMap((s) => (s ? s.pullEvents() : []));
  if (pending.length === 0) return;
  await deps.publisher.publish(stampEvents(pending, ctx, deps.ids));
}
