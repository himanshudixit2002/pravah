import { EventCatalog, type EventDefinition, type EventPublisher } from '@pravah/events';
import { type IdGenerator, type OrganizationId } from '@pravah/kernel';
import { type z } from 'zod';
import { type OperationMeta } from '../domain/operations';
import { type PendingEvent } from '../domain/pending-event';

/**
 * Stamps id, time, tenant, actor and causation onto the events an operation produced and hands
 * them to the publisher in one batch. With Supabase the publisher is `outboxAppendedBySql`: the
 * SQL function already appended the same events inside its transaction.
 */
export async function publishPending(
  publisher: EventPublisher,
  ids: IdGenerator,
  meta: OperationMeta,
  organizationId: OrganizationId,
  events: readonly PendingEvent[],
): Promise<void> {
  if (events.length === 0) return;
  await publisher.publish(
    events.map((event) => {
      const definition = EventCatalog[event.name] as EventDefinition<string, z.ZodType>;
      return definition.create(event.payload, {
        id: ids.next(),
        occurredAt: meta.now,
        organizationId,
        actorId: meta.actorId,
        correlationId: meta.correlationId,
        causationId: meta.causationId,
      });
    }),
  );
}
