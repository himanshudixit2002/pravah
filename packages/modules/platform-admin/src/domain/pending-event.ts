import { type EventName, type EventPayload } from '@pravah/events';

/**
 * An event a domain decision wants published. The application layer stamps ids, time and actor
 * onto it (see `application/events.ts`), so the domain never needs an id generator for events.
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
