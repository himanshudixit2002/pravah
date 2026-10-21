import { type z } from 'zod';
import { EventCatalog } from './catalog';
import { type EventDefinition, type EventEnvelope } from './envelope';

export type EventCatalogType = typeof EventCatalog;
export type EventName = Extract<keyof EventCatalogType, string>;

type SchemaOf<N extends EventName> =
  EventCatalogType[N] extends EventDefinition<string, infer S> ? S : never;

export type EventPayload<N extends EventName> = z.output<SchemaOf<N>>;
export type EventOf<N extends EventName> = EventEnvelope<N, EventPayload<N>>;
export type AnyDomainEvent = { [N in EventName]: EventOf<N> }[EventName];

export const EVENT_NAMES = Object.keys(EventCatalog) as EventName[];

export function isEventName(value: unknown): value is EventName {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(EventCatalog, value);
}
