import { z } from 'zod';
import { IsoDateTimeSchema, UuidSchema } from './schemas';

/**
 * Every event crosses module boundaries wrapped in this envelope. Delivery is at least once, so
 * consumers deduplicate on `id`. `correlationId` follows a request from web through functions to the
 * database; `causationId` is the id of the event or command that produced this one.
 */
export interface EventEnvelope<N extends string = string, P = unknown> {
  readonly id: string;
  readonly name: N;
  readonly version: number;
  readonly occurredAt: string;
  readonly organizationId: string | null;
  readonly actorId: string | null;
  readonly correlationId: string;
  readonly causationId: string | null;
  readonly payload: P;
}

export interface EventMeta {
  readonly id: string;
  readonly occurredAt: Date;
  readonly organizationId?: string | null;
  readonly actorId?: string | null;
  readonly correlationId?: string;
  readonly causationId?: string | null;
}

export const EventEnvelopeSchema = z.object({
  id: UuidSchema,
  name: z.string().min(1),
  version: z.number().int().positive(),
  occurredAt: IsoDateTimeSchema,
  organizationId: UuidSchema.nullable(),
  actorId: z.string().nullable(),
  correlationId: z.string().min(1),
  causationId: z.string().nullable(),
  payload: z.unknown(),
});

export interface EventDefinition<N extends string, S extends z.ZodType> {
  readonly name: N;
  readonly version: number;
  readonly schema: S;
  /** Builds a validated envelope. Throws on an invalid payload: a producer bug, not an expected failure. */
  create(payload: z.input<S>, meta: EventMeta): EventEnvelope<N, z.output<S>>;
  /** Type guard for handlers. */
  matches(event: EventEnvelope): event is EventEnvelope<N, z.output<S>>;
}

export function defineEvent<N extends string, S extends z.ZodType>(
  name: N,
  version: number,
  schema: S,
): EventDefinition<N, S> {
  return {
    name,
    version,
    schema,
    create(payload, meta) {
      const parsed: z.output<S> = schema.parse(payload);
      return {
        id: meta.id,
        name,
        version,
        occurredAt: meta.occurredAt.toISOString(),
        organizationId: meta.organizationId ?? null,
        actorId: meta.actorId ?? null,
        correlationId: meta.correlationId ?? meta.id,
        causationId: meta.causationId ?? null,
        payload: parsed,
      };
    },
    matches(event): event is EventEnvelope<N, z.output<S>> {
      return event.name === name && event.version === version;
    },
  };
}
