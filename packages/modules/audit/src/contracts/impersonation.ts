import { MAX_PAGE_SIZE } from '@pravah/kernel';
import { z } from 'zod';
import { DEVICE_MAX_LENGTH } from '../domain/audit-entry';
import {
  CONSENT_REFERENCE_MAX_LENGTH,
  IMPERSONATION_STATUSES,
  MAX_IMPERSONATION_MINUTES,
  REASON_MAX_LENGTH,
  impersonationState,
  type ImpersonationSession,
} from '../domain/impersonation';
import { IP_MAX_LENGTH } from '../domain/ip';

export const ImpersonationStatusSchema = z.enum(IMPERSONATION_STATUSES);
export const ImpersonationStateSchema = z.enum(['active', 'ended', 'expired']);

export const ImpersonationSessionDtoSchema = z.object({
  id: z.uuid(),
  adminUserId: z.uuid(),
  organizationId: z.uuid(),
  targetUserId: z.uuid(),
  consentReference: z.string(),
  reason: z.string(),
  status: ImpersonationStatusSchema,
  /** Status with expiry applied, computed at the time of the response. */
  state: ImpersonationStateSchema,
  startedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
  endedBy: z.uuid().nullable(),
  ip: z.string().nullable(),
  device: z.string().nullable(),
  version: z.number().int().positive(),
});
export type ImpersonationSessionDto = z.infer<typeof ImpersonationSessionDtoSchema>;

export function toImpersonationSessionDto(
  session: ImpersonationSession,
  now: Date,
): ImpersonationSessionDto {
  return {
    id: session.id,
    adminUserId: session.adminUserId,
    organizationId: session.organizationId,
    targetUserId: session.targetUserId,
    consentReference: session.consentReference,
    reason: session.reason,
    status: session.status,
    state: impersonationState(session, now),
    startedAt: session.startedAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
    endedAt: session.endedAt?.toISOString() ?? null,
    endedBy: session.endedBy,
    ip: session.ip,
    device: session.device,
    version: session.version,
  };
}

export const StartImpersonationSessionInputSchema = z.object({
  organizationId: z.uuid(),
  targetUserId: z.uuid(),
  consentReference: z.string().trim().min(1).max(CONSENT_REFERENCE_MAX_LENGTH),
  reason: z.string().trim().min(1).max(REASON_MAX_LENGTH),
  maxMinutes: z.number().int().min(1).max(MAX_IMPERSONATION_MINUTES).optional(),
  ip: z.string().max(IP_MAX_LENGTH).nullable().optional(),
  device: z.string().max(DEVICE_MAX_LENGTH).nullable().optional(),
});
export type StartImpersonationSessionInput = z.infer<typeof StartImpersonationSessionInputSchema>;

export const EndImpersonationSessionInputSchema = z.object({ sessionId: z.uuid() });
export type EndImpersonationSessionInput = z.infer<typeof EndImpersonationSessionInputSchema>;

export const GetImpersonationSessionInputSchema = z.object({ sessionId: z.uuid() });
export type GetImpersonationSessionInput = z.infer<typeof GetImpersonationSessionInputSchema>;

export const ListImpersonationSessionsInputSchema = z.object({
  organizationId: z.uuid().optional(),
  adminUserId: z.uuid().optional(),
  targetUserId: z.uuid().optional(),
  activeOnly: z.boolean().optional(),
  limit: z.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
  cursor: z.string().min(1).optional(),
});
export type ListImpersonationSessionsInput = z.infer<typeof ListImpersonationSessionsInputSchema>;
