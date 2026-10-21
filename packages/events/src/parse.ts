import { CommonErrors, defineError, err, ok, type Result } from '@pravah/kernel';
import { EventCatalog } from './catalog';
import { EventEnvelopeSchema, type EventEnvelope } from './envelope';
import { isEventName, type AnyDomainEvent } from './types';

export const UnknownEvent = defineError('EVENT_UNKNOWN', 'Unknown event name');
export const UnsupportedEventVersion = defineError(
  'EVENT_VERSION_UNSUPPORTED',
  'Unsupported event version',
);
export const InvalidEventPayload = defineError(
  'EVENT_PAYLOAD_INVALID',
  'Event payload failed validation',
);

/**
 * Turns an untrusted row (outbox, queue message, webhook replay) into a typed domain event.
 * Unknown names and versions are expected failures, not crashes: a worker can skip or park them.
 */
export function parseDomainEvent(raw: unknown): Result<AnyDomainEvent> {
  const envelope = EventEnvelopeSchema.safeParse(raw);
  if (!envelope.success) {
    return err(
      CommonErrors.ValidationFailed({
        issues: envelope.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      }),
    );
  }
  const { name, version, payload } = envelope.data;
  if (!isEventName(name)) return err(UnknownEvent({ name }));
  const definition = EventCatalog[name];
  if (definition.version !== version)
    return err(UnsupportedEventVersion({ name, version, supported: definition.version }));
  const parsedPayload = definition.schema.safeParse(payload);
  if (!parsedPayload.success) {
    return err(
      InvalidEventPayload({
        name,
        issues: parsedPayload.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      }),
    );
  }
  return ok({ ...envelope.data, name, payload: parsedPayload.data } as AnyDomainEvent);
}

export function serializeDomainEvent(event: EventEnvelope): string {
  return JSON.stringify(event);
}
