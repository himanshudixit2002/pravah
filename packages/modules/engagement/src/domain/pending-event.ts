import { type EventName, type EventPayload } from '@pravah/events';

/**
 * An event the domain wants published. The application layer stamps id, time and actor onto it, so the
 * domain needs neither an id generator nor a clock for events. In production the SQL function appends
 * the same event to the outbox; the in-memory adapters publish what the use case pulled.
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

/** Aggregates hold one and expose `pullEvents()`. */
export class EventCollector {
  private pending: PendingEvent[] = [];

  record(event: PendingEvent): void {
    this.pending.push(event);
  }

  /** Returns the collected events and clears the buffer. */
  pull(): PendingEvent[] {
    const events = this.pending;
    this.pending = [];
    return events;
  }
}

/** ISO-8601 with milliseconds and `Z`, the shape `IsoDateTimeSchema` and the SQL helpers produce. */
export function isoString(at: Date): string {
  return at.toISOString();
}
