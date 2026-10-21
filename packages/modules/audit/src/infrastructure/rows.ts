import { CommonErrors, asId, err, ok, type Result } from '@pravah/kernel';
import { z } from 'zod';
import { ActorTypeSchema, ShallowDiffDtoSchema } from '../contracts/audit-entry';
import { ImpersonationStatusSchema } from '../contracts/impersonation';
import { JsonValueSchema } from '../contracts/json';
import { type AuditEntry } from '../domain/audit-entry';
import { type ImpersonationSession } from '../domain/impersonation';

/** PostgREST renders timestamptz with an offset (`+00:00`) and inet as plain text. */
const TimestampSchema = z.iso.datetime({ offset: true });

/** `inet` may be rendered with a full host mask (`/32`, `/128`) by some casts; a single host needs none. */
export function normalizeInet(value: string | null): string | null {
  return value === null ? null : value.replace(/\/(32|128)$/, '');
}

export const AuditEntryRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid().nullable(),
  actor_id: z.uuid().nullable(),
  actor_type: ActorTypeSchema,
  action: z.string(),
  subject_type: z.string(),
  subject_id: z.string(),
  before: JsonValueSchema.nullable(),
  after: JsonValueSchema.nullable(),
  diff: ShallowDiffDtoSchema.nullable(),
  ip: z.string().nullable(),
  device: z.string().nullable(),
  correlation_id: z.string(),
  event_id: z.uuid().nullable(),
  occurred_at: TimestampSchema,
});
export type AuditEntryRow = z.infer<typeof AuditEntryRowSchema>;

export function auditEntryFromRow(row: AuditEntryRow): AuditEntry {
  return {
    id: asId<'AuditEntryId'>(row.id),
    organizationId:
      row.organization_id === null ? null : asId<'OrganizationId'>(row.organization_id),
    actorId: row.actor_id === null ? null : asId<'UserId'>(row.actor_id),
    actorType: row.actor_type,
    action: row.action,
    subjectType: row.subject_type,
    subjectId: row.subject_id,
    before: row.before,
    after: row.after,
    diff: row.diff,
    ip: normalizeInet(row.ip),
    device: row.device,
    correlationId: row.correlation_id,
    eventId: row.event_id,
    occurredAt: new Date(row.occurred_at),
  };
}

export const ImpersonationSessionRowSchema = z.object({
  id: z.uuid(),
  admin_user_id: z.uuid(),
  organization_id: z.uuid(),
  target_user_id: z.uuid(),
  consent_reference: z.string(),
  reason: z.string(),
  status: ImpersonationStatusSchema,
  started_at: TimestampSchema,
  expires_at: TimestampSchema,
  ended_at: TimestampSchema.nullable(),
  ended_by: z.uuid().nullable(),
  ip: z.string().nullable(),
  device: z.string().nullable(),
  version: z.number().int().positive(),
});
export type ImpersonationSessionRow = z.infer<typeof ImpersonationSessionRowSchema>;

export function impersonationSessionFromRow(row: ImpersonationSessionRow): ImpersonationSession {
  return {
    id: asId<'ImpersonationSessionId'>(row.id),
    adminUserId: asId<'UserId'>(row.admin_user_id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    targetUserId: asId<'UserId'>(row.target_user_id),
    consentReference: row.consent_reference,
    reason: row.reason,
    status: row.status,
    startedAt: new Date(row.started_at),
    expiresAt: new Date(row.expires_at),
    endedAt: row.ended_at === null ? null : new Date(row.ended_at),
    endedBy: row.ended_by === null ? null : asId<'UserId'>(row.ended_by),
    ip: normalizeInet(row.ip),
    device: row.device,
    version: row.version,
  };
}

/** Validates one row returned by an RPC. A shape mismatch is a deployment bug, reported as UNEXPECTED. */
export function parseRow<S extends z.ZodType>(schema: S, data: unknown): Result<z.output<S>> {
  const parsed = schema.safeParse(data);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.Unexpected({
      reason: 'rpc returned an unexpected row shape',
      issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    }),
  );
}

export function parseRows<S extends z.ZodType>(schema: S, data: unknown): Result<z.output<S>[]> {
  return parseRow(z.array(schema), data);
}
