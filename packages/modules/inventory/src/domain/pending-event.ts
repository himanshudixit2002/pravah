import { type EventName, type EventPayload } from '@pravah/events';

/**
 * An event a stock operation produced. The application layer stamps ids, time and actor onto it
 * (see `application/events.ts`), so the domain never needs an id generator or a clock for events.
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
