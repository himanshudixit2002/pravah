import { EventCatalog, type EventDefinition } from '@pravah/events';
import { type OrganizationId } from '@pravah/kernel';
import { type z } from 'zod';
import { type PendingEvent } from '../../domain/pending-event';
import { type WriteMeta } from '../../domain/ports';
import { type InMemoryContext } from './store';

/**
 * The in-memory half of ADR-0051: the repository that persisted a change publishes the events its
 * aggregate collected, stamped with an id, the write time, tenant, actor and correlation id.
 */
export async function publishPending(
  context: InMemoryContext,
  organizationId: OrganizationId,
  meta: WriteMeta,
  events: readonly PendingEvent[],
): Promise<void> {
  if (context.publisher === null || events.length === 0) return;
  await context.publisher.publish(
    events.map((event) => {
      const definition = EventCatalog[event.name] as EventDefinition<string, z.ZodType>;
      return definition.create(event.payload, {
        id: context.ids.next(),
        occurredAt: meta.now,
        organizationId,
        actorId: meta.actor.userId,
        correlationId: meta.correlationId,
      });
    }),
  );
}
