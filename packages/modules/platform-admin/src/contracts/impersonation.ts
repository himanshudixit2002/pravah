import { z } from 'zod';
import {
  CONSENT_REFERENCE_MAX,
  IMPERSONATION_REASON_MAX,
  IMPERSONATION_TOKEN_PATTERN,
} from '../domain/impersonation';
import { ACTION_PATTERN, SUBJECT_ID_MAX_LENGTH, SUBJECT_TYPE_PATTERN } from '../domain/validation';
import { IsoDateTimeSchema, JsonObjectSchema, UuidSchema } from './common';

export const ImpersonationTokenSchema = z.string().regex(IMPERSONATION_TOKEN_PATTERN);

export const StartImpersonationInputSchema = z.object({
  organizationId: UuidSchema,
  targetUserId: UuidSchema,
  /** The ticket, email or call reference where the user agreed to be viewed. */
  consentReference: z.string().trim().min(1).max(CONSENT_REFERENCE_MAX),
  reason: z.string().trim().min(1).max(IMPERSONATION_REASON_MAX),
  ip: z.string().max(64).nullable().optional(),
  device: z.string().max(500).nullable().optional(),
});
export type StartImpersonationInput = z.input<typeof StartImpersonationInputSchema>;

export const ImpersonationGrantDtoSchema = z.object({
  tokenId: UuidSchema,
  sessionId: UuidSchema,
  adminUserId: UuidSchema,
  targetUserId: UuidSchema,
  organizationId: UuidSchema,
  consentReference: z.string(),
  expiresAt: IsoDateTimeSchema,
  endedAt: IsoDateTimeSchema.nullable(),
});
export type ImpersonationGrantDto = z.infer<typeof ImpersonationGrantDtoSchema>;

/** The raw token appears here once; keep it in an http-only cookie, never in a URL. */
export const StartedImpersonationDtoSchema = z.object({
  token: ImpersonationTokenSchema,
  grant: ImpersonationGrantDtoSchema,
});
export type StartedImpersonationDto = z.infer<typeof StartedImpersonationDtoSchema>;

export const ValidateImpersonationTokenInputSchema = z.object({ token: ImpersonationTokenSchema });
export type ValidateImpersonationTokenInput = z.input<typeof ValidateImpersonationTokenInputSchema>;

/** End by session id (the admin console) or by token (the banner inside the viewed session). */
export const EndImpersonationInputSchema = z.union([
  z.object({ sessionId: UuidSchema }),
  z.object({ token: ImpersonationTokenSchema }),
]);
export type EndImpersonationInput = z.input<typeof EndImpersonationInputSchema>;

export const RecordImpersonatedActionInputSchema = z.object({
  token: ImpersonationTokenSchema,
  action: z.string().regex(ACTION_PATTERN),
  subjectType: z.string().regex(SUBJECT_TYPE_PATTERN).nullable().optional(),
  subjectId: z.string().trim().min(1).max(SUBJECT_ID_MAX_LENGTH).nullable().optional(),
  details: JsonObjectSchema.optional(),
});
export type RecordImpersonatedActionInput = z.input<typeof RecordImpersonatedActionInputSchema>;

export const RecordedImpersonatedActionDtoSchema = z.object({ auditEntryId: UuidSchema });
export type RecordedImpersonatedActionDto = z.infer<typeof RecordedImpersonatedActionDtoSchema>;
