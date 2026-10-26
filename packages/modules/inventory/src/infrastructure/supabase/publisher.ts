import { type EventPublisher } from '@pravah/events';

/**
 * In production every event-producing write of this context is a SQL function that calls
 * `app.append_event` inside its own transaction (ADR-0005), so by the time a use case publishes the
 * events it built from the operation outcome they are already in the outbox. This publisher makes
 * that explicit instead of double-writing; tests and demos use the `InMemoryEventBus`.
 */
export const outboxAppendedBySql: EventPublisher = {
  publish: () => Promise.resolve(),
};
