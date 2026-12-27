import {
  EventCatalog,
  type EventDefinition,
  type EventEnvelope,
  type EventPublisher,
} from '@pravah/events';
import { type Clock, type IdGenerator } from '@pravah/kernel';
import { type z } from 'zod';
import { type PendingEvent } from '../domain/pending-event';

export interface StampMeta {
  readonly organizationId: string | null;
  readonly actorId: string | null;
  readonly correlationId: string;
}

/** Stamps id, time, tenant and actor onto pending events, as `app.append_event` does in SQL. */
export function stampEvents(
  events: readonly PendingEvent[],
  meta: StampMeta,
  ids: IdGenerator,
  clock: Clock,
): EventEnvelope[] {
  const occurredAt = clock.now();
  return events.map((event) => {
    const definition = EventCatalog[event.name] as EventDefinition<string, z.ZodType>;
    return definition.create(event.payload, {
      id: ids.next(),
      occurredAt,
      organizationId: meta.organizationId,
      actorId: meta.actorId,
      correlationId: meta.correlationId,
    });
  });
}

export async function publishPending(
  publisher: EventPublisher,
  events: readonly PendingEvent[],
  meta: StampMeta,
  ids: IdGenerator,
  clock: Clock,
): Promise<void> {
  if (events.length === 0) return;
  await publisher.publish(stampEvents(events, meta, ids, clock));
}
