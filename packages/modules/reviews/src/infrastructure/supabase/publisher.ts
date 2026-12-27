import { type EventPublisher } from '@pravah/events';

/**
 * In production every event-producing write of this context is a SQL function that calls
 * `app.append_event` inside its own transaction (ADR-0005): `reviews_post` appends `ReviewPosted`
 * and the `reviews_refresh_aggregate` trigger appends `RatingAggregateChanged`. By the time a use
 * case publishes the events it pulled from the aggregate they are already in the outbox, so this
 * publisher makes that explicit instead of double-writing; tests and demos use the `InMemoryEventBus`.
 */
export const outboxAppendedBySql: EventPublisher = {
  publish: () => Promise.resolve(),
};
