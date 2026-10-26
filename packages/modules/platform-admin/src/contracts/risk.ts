import { z } from 'zod';
import {
  RISK_DEDUPE_KEY_MAX,
  RISK_RESOLUTIONS,
  RISK_SCORE_MAX,
  RISK_SCORE_MIN,
  RISK_SIGNAL_KINDS,
  RISK_SIGNAL_STATUSES,
  RISK_SOURCE_PATTERN,
} from '../domain/risk-signal';
import { SUBJECT_ID_MAX_LENGTH, SUBJECT_TYPE_PATTERN } from '../domain/validation';
import { BlocklistEntryDtoSchema, BlocklistKindSchema } from './blocklist';
import {
  IsoDateTimeSchema,
  JsonObjectSchema,
  PageInputShape,
  ReasonSchema,
  UuidSchema,
  pageDtoSchema,
} from './common';

export const RiskSignalKindSchema = z.enum(RISK_SIGNAL_KINDS);
export const RiskSignalStatusSchema = z.enum(RISK_SIGNAL_STATUSES);
const ScoreSchema = z.number().int().min(RISK_SCORE_MIN).max(RISK_SCORE_MAX);

/** `RiskSignalSink.record` across a process boundary (an edge function relaying a signal). */
export const RecordRiskSignalInputSchema = z.object({
  organizationId: UuidSchema.nullable(),
  kind: RiskSignalKindSchema,
  subjectType: z.string().regex(SUBJECT_TYPE_PATTERN),
  subjectId: z.string().trim().min(1).max(SUBJECT_ID_MAX_LENGTH),
  customerId: UuidSchema.nullable().optional(),
  score: ScoreSchema,
  details: JsonObjectSchema.optional(),
  source: z.string().regex(RISK_SOURCE_PATTERN),
  dedupeKey: z.string().trim().min(1).max(RISK_DEDUPE_KEY_MAX).nullable().optional(),
});
export type RecordRiskSignalInput = z.input<typeof RecordRiskSignalInputSchema>;

export const RiskSignalDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema.nullable(),
  kind: RiskSignalKindSchema,
  subjectType: z.string(),
  subjectId: z.string(),
  customerId: UuidSchema.nullable(),
  score: ScoreSchema,
  details: JsonObjectSchema,
  source: z.string(),
  dedupeKey: z.string().nullable(),
  status: RiskSignalStatusSchema,
  resolutionNote: z.string().nullable(),
  resolvedBy: UuidSchema.nullable(),
  resolvedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type RiskSignalDto = z.infer<typeof RiskSignalDtoSchema>;

export const RiskSignalPageDtoSchema = pageDtoSchema(RiskSignalDtoSchema);
export type RiskSignalPageDto = z.infer<typeof RiskSignalPageDtoSchema>;

export const ListRiskSignalsInputSchema = z.object({
  /** Defaults to the open triage queue, highest score first. */
  status: RiskSignalStatusSchema.default('open'),
  kind: RiskSignalKindSchema.optional(),
  organizationId: UuidSchema.optional(),
  minScore: ScoreSchema.optional(),
  ...PageInputShape,
});
export type ListRiskSignalsInput = z.input<typeof ListRiskSignalsInputSchema>;

export const BlockRequestSchema = z.object({
  kind: BlocklistKindSchema,
  value: z.string().min(1).max(320),
  expiresAt: IsoDateTimeSchema.nullable().optional(),
});

export const ResolveRiskSignalInputSchema = z.object({
  signalId: UuidSchema,
  resolution: z.enum(RISK_RESOLUTIONS),
  note: ReasonSchema,
  /** Required (1-10 entries) with `blocked`; empty with `resolved`. */
  block: z.array(BlockRequestSchema).max(10).default([]),
});
export type ResolveRiskSignalInput = z.input<typeof ResolveRiskSignalInputSchema>;

export const RiskResolutionDtoSchema = z.object({
  signal: RiskSignalDtoSchema,
  entries: z.array(BlocklistEntryDtoSchema),
});
export type RiskResolutionDto = z.infer<typeof RiskResolutionDtoSchema>;
