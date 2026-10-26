import { z } from 'zod';
import { BUSINESS_STATUSES } from '../domain/business';
import { VERIFICATION_DECISIONS, VERIFICATION_STATUSES } from '../domain/verification';
import { REASON_MAX_LENGTH } from '../domain/validation';
import { IsoDateTimeSchema, PageInputShape, UuidSchema, pageDtoSchema } from './common';

export const VerificationStatusSchema = z.enum(VERIFICATION_STATUSES);

export const ListVerificationQueueInputSchema = z.object({
  status: z.enum([...VERIFICATION_STATUSES, 'all']).default('pending'),
  organizationId: UuidSchema.optional(),
  ...PageInputShape,
});
export type ListVerificationQueueInput = z.input<typeof ListVerificationQueueInputSchema>;

export const VerificationRequestDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  businessName: z.string(),
  businessSlug: z.string(),
  businessStatus: z.enum(BUSINESS_STATUSES),
  status: VerificationStatusSchema,
  documentFileIds: z.array(UuidSchema),
  notes: z.string().nullable(),
  requestedBy: UuidSchema.nullable(),
  decidedBy: UuidSchema.nullable(),
  decidedAt: IsoDateTimeSchema.nullable(),
  reason: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
});
export type VerificationRequestDto = z.infer<typeof VerificationRequestDtoSchema>;

export const VerificationPageDtoSchema = pageDtoSchema(VerificationRequestDtoSchema);
export type VerificationPageDto = z.infer<typeof VerificationPageDtoSchema>;

export const GetVerificationRequestInputSchema = z.object({ requestId: UuidSchema });
export type GetVerificationRequestInput = z.input<typeof GetVerificationRequestInputSchema>;

/** A document of the request with a short-lived URL, or the reason it could not be signed. */
export const VerificationDocumentDtoSchema = z.object({
  fileId: UuidSchema,
  url: z.string().nullable(),
  expiresAt: IsoDateTimeSchema.nullable(),
  error: z.string().nullable(),
});
export type VerificationDocumentDto = z.infer<typeof VerificationDocumentDtoSchema>;

export const VerificationRequestDetailDtoSchema = z.object({
  request: VerificationRequestDtoSchema,
  documents: z.array(VerificationDocumentDtoSchema),
});
export type VerificationRequestDetailDto = z.infer<typeof VerificationRequestDetailDtoSchema>;

export const DecideVerificationInputSchema = z.object({
  requestId: UuidSchema,
  decision: z.enum(VERIFICATION_DECISIONS),
  /** Required (3+ characters) to reject; an optional note to approve. */
  reason: z.string().trim().max(REASON_MAX_LENGTH).nullable().optional(),
});
export type DecideVerificationInput = z.input<typeof DecideVerificationInputSchema>;
