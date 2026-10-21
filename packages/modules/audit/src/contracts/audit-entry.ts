import { z } from 'zod';
import { ACTOR_TYPES, type AuditEntry } from '../domain/audit-entry';
import { JsonValueSchema } from './json';

export const ActorTypeSchema = z.enum(ACTOR_TYPES);

export const FieldChangeDtoSchema = z.object({
  before: JsonValueSchema.nullable(),
  after: JsonValueSchema.nullable(),
});

export const ShallowDiffDtoSchema = z.record(z.string(), FieldChangeDtoSchema);

/** One audit entry as the web and mobile apps receive it. Dates are ISO strings. */
export const AuditEntryDtoSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid().nullable(),
  actorId: z.uuid().nullable(),
  actorType: ActorTypeSchema,
  action: z.string(),
  subjectType: z.string(),
  subjectId: z.string(),
  before: JsonValueSchema.nullable(),
  after: JsonValueSchema.nullable(),
  diff: ShallowDiffDtoSchema.nullable(),
  ip: z.string().nullable(),
  device: z.string().nullable(),
  correlationId: z.string(),
  eventId: z.uuid().nullable(),
  occurredAt: z.iso.datetime(),
});
export type AuditEntryDto = z.infer<typeof AuditEntryDtoSchema>;

export function toAuditEntryDto(entry: AuditEntry): AuditEntryDto {
  return {
    id: entry.id,
    organizationId: entry.organizationId,
    actorId: entry.actorId,
    actorType: entry.actorType,
    action: entry.action,
    subjectType: entry.subjectType,
    subjectId: entry.subjectId,
    before: entry.before,
    after: entry.after,
    diff: entry.diff,
    ip: entry.ip,
    device: entry.device,
    correlationId: entry.correlationId,
    eventId: entry.eventId,
    occurredAt: entry.occurredAt.toISOString(),
  };
}

export const AuditEntryPageDtoSchema = z.object({
  items: z.array(AuditEntryDtoSchema),
  nextCursor: z.string().nullable(),
});
export type AuditEntryPageDto = z.infer<typeof AuditEntryPageDtoSchema>;
