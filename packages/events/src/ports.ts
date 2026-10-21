import { type AsyncResult, type Logger } from '@pravah/kernel';
import { type EventEnvelope } from './envelope';
import { type AnyDomainEvent, type EventName, type EventOf } from './types';

/**
 * Port implemented by infrastructure: appends events to the transactional outbox. Infrastructure
 * guarantees the append happens in the same database transaction as the state change.
 */
export interface EventPublisher {
  publish(events: readonly EventEnvelope[]): Promise<void>;
}

export interface HandlerContext {
  readonly logger: Logger;
  /** Attempt number, starting at 1. Handlers may use it to decide on retries vs. parking. */
  readonly attempt: number;
}

/**
 * A subscriber to one event. `name` must be globally unique (convention: `<module>.<purpose>`), because
 * idempotency is tracked per (eventId, handlerName).
 */
export interface EventHandler<N extends EventName = EventName> {
  readonly name: string;
  readonly event: N;
  handle(event: EventOf<N>, context: HandlerContext): AsyncResult<void>;
}

export function defineHandler<N extends EventName>(handler: EventHandler<N>): EventHandler<N> {
  return handler;
}

/** Port: remembers which (event, handler) pairs already ran, so at-least-once delivery becomes effectively once. */
export interface ProcessedEventStore {
  wasProcessed(eventId: string, handlerName: string): Promise<boolean>;
  markProcessed(eventId: string, handlerName: string): Promise<void>;
}

export interface DispatchOutcome {
  readonly handlerName: string;
  readonly status: 'handled' | 'skipped_duplicate' | 'failed';
  readonly errorCode?: string;
  readonly errorMessage?: string;
}

export interface DispatchReport {
  readonly eventId: string;
  readonly eventName: string;
  readonly outcomes: readonly DispatchOutcome[];
  readonly allSucceeded: boolean;
}

export type AnyEventHandler = EventHandler<EventName>;

export type HandlerFor<E extends AnyDomainEvent> = EventHandler<E['name']>;
