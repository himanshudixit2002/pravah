import { type EventName, type EventPayload } from '@pravah/events';

/**
 * An event a write wants published. The adapter that performs the write stamps id, time and actor on
 * it (ADR-0051): the SQL function through `app.append_event`, the in-memory store through the
 * injected `EventPublisher`. The domain never needs an id generator or a clock for events.
 */
export interface PendingEvent<N extends EventName = EventName> {
  readonly name: N;
  readonly payload: EventPayload<N>;
}

export function pendingEvent<N extends EventName>(
  name: N,
  payload: EventPayload<N>,
): PendingEvent<N> {
  return { name, payload };
}
