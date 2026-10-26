import {
  EventCatalog,
  type EventDefinition,
  type EventEnvelope,
  type EventName,
  type EventPublisher,
} from '@pravah/events';
import { type ActorContext, type IdGenerator } from '@pravah/kernel';
import { type z } from 'zod';
import { type PendingEvent } from '../domain/pending-event';

/**
 * Stamps id, time, tenant and actor onto pending events. Use cases stamp *before* writing so the
 * in-memory adapters can audit with the event id (ADR-0128); the SQL functions append their own
 * envelopes and the Supabase publisher drops these.
 */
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

/** The id of the first stamped event with this name (the one the audit entry links to). */
export function eventIdOf(envelopes: readonly EventEnvelope[], name: EventName): string | null {
  return envelopes.find((e) => e.name === name)?.id ?? null;
}

export async function publishAll(
  publisher: EventPublisher,
  envelopes: readonly EventEnvelope[],
): Promise<void> {
  if (envelopes.length > 0) await publisher.publish(envelopes);
}
