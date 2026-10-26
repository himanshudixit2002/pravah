import { z } from 'zod';
import {
  MODERATION_ACTIONS,
  MODERATION_OUTCOMES,
  MODERATION_STATUSES,
  MODERATION_SUBJECT_TYPES,
  REPORT_DETAILS_MAX,
  REPORT_REASONS,
} from '../domain/moderation';
import { REASON_MAX_LENGTH } from '../domain/validation';
import { IsoDateTimeSchema, PageInputShape, UuidSchema, pageDtoSchema } from './common';

export const ModerationSubjectTypeSchema = z.enum(MODERATION_SUBJECT_TYPES);
export const ReportReasonSchema = z.enum(REPORT_REASONS);
export const ModerationStatusSchema = z.enum(MODERATION_STATUSES);
export const ModerationActionSchema = z.enum(MODERATION_ACTIONS);

/** What a signed-in user (or the reviews module on their behalf) sends to report content. */
export const ReportContentInputSchema = z.object({
  subjectType: ModerationSubjectTypeSchema,
  subjectId: UuidSchema,
  /** The business the content belongs to (the business itself for `business` reports). */
  organizationId: UuidSchema,
  reason: ReportReasonSchema,
  details: z.string().trim().max(REPORT_DETAILS_MAX).nullable().optional(),
});
export type ReportContentInput = z.input<typeof ReportContentInputSchema>;

export const ModerationCaseDtoSchema = z.object({
  id: UuidSchema,
  subjectType: ModerationSubjectTypeSchema,
  subjectId: UuidSchema,
  organizationId: UuidSchema,
  reporterUserId: UuidSchema.nullable(),
  reason: ReportReasonSchema,
  details: z.string().nullable(),
  status: ModerationStatusSchema,
  decision: ModerationActionSchema.nullable(),
  decisionNote: z.string().nullable(),
  decidedBy: UuidSchema.nullable(),
  decidedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  openReportsForSubject: z.number().int().nonnegative(),
});
export type ModerationCaseDto = z.infer<typeof ModerationCaseDtoSchema>;

export const ModerationPageDtoSchema = pageDtoSchema(ModerationCaseDtoSchema);
export type ModerationPageDto = z.infer<typeof ModerationPageDtoSchema>;

export const ListModerationQueueInputSchema = z.object({
  /** Defaults to the open queue (oldest first); decided cases list newest first. */
  status: ModerationStatusSchema.default('open'),
  subjectType: ModerationSubjectTypeSchema.optional(),
  organizationId: UuidSchema.optional(),
  ...PageInputShape,
});
export type ListModerationQueueInput = z.input<typeof ListModerationQueueInputSchema>;

export const ListMyReportsInputSchema = z.object({ ...PageInputShape });
export type ListMyReportsInput = z.input<typeof ListMyReportsInputSchema>;

export const DecideModerationInputSchema = z.object({
  caseId: UuidSchema,
  outcome: z.enum(MODERATION_OUTCOMES),
  /** `hide` or `remove` to action; omitted to dismiss. */
  action: ModerationActionSchema.nullable().optional(),
  /** Required to action (shown to the business); optional to dismiss. */
  note: z.string().trim().max(REASON_MAX_LENGTH).nullable().optional(),
});
export type DecideModerationInput = z.input<typeof DecideModerationInputSchema>;

export const ModerationDecisionDtoSchema = z.object({
  case: ModerationCaseDtoSchema,
  /** Open reports about the same subject closed by this decision (this one included). */
  closedReports: z.number().int().positive(),
  /** Whether a module-registered handler applied the decision to the content synchronously. */
  appliedByHandler: z.boolean(),
});
export type ModerationDecisionDto = z.infer<typeof ModerationDecisionDtoSchema>;
