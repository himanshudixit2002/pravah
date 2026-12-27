import { z } from 'zod';
import { DRAW_MODES, DRAW_STATUSES, ENTROPY_SOURCES } from '../domain/draw/draw-status';
import { ENTRY_SOURCES, ENTRY_STATUSES, INELIGIBLE_REASONS } from '../domain/draw/entry';
import { ENTROPY_MAX_LENGTH, MAX_ENTRY_WEIGHT } from '../domain/draw/fairness';
import { IsoDateTimeSchema, PageInputSchema, UuidSchema } from './common';

export const DrawStatusSchema = z.enum(DRAW_STATUSES);
export const DrawModeSchema = z.enum(DRAW_MODES);

export const TierInputSchema = z.object({
  tierNo: z.number().int().min(1).max(20),
  name: z.string().min(1).max(80),
  prizeId: UuidSchema,
  winnerCount: z.number().int().min(1).max(10_000),
  alternateCount: z.number().int().min(0).max(10_000),
});
export type TierInput = z.infer<typeof TierInputSchema>;

export const ComplianceSchema = z.object({
  terms: z.string().max(10_000),
  jurisdiction: z.string().regex(/^[A-Z]{2}$/),
  eligibleRegions: z.array(z.string().regex(/^[A-Z0-9]{2,3}$/)).max(40),
  minimumAge: z.number().int().min(0).max(100).nullable(),
  freeEntryEnabled: z.boolean(),
});
export type ComplianceDto = z.infer<typeof ComplianceSchema>;

const DrawSettingsSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).nullable().optional(),
  mode: DrawModeSchema,
  scheduledAt: IsoDateTimeSchema,
  entriesCloseAt: IsoDateTimeSchema.optional(),
  timezone: z.string().min(1).max(60).optional(),
  entropyValue: z.string().max(ENTROPY_MAX_LENGTH).nullable().optional(),
  onePrizePerCustomer: z.boolean().optional(),
  compliance: ComplianceSchema.optional(),
  tiers: z.array(TierInputSchema).min(1).max(20),
});

export const CreateDrawInputSchema = DrawSettingsSchema.extend({ campaignId: UuidSchema });
export type CreateDrawInput = z.input<typeof CreateDrawInputSchema>;

export const UpdateDrawInputSchema = DrawSettingsSchema.partial().extend({
  drawId: UuidSchema,
  expectedVersion: z.number().int().positive(),
});
export type UpdateDrawInput = z.input<typeof UpdateDrawInputSchema>;

/** Schedule, commit, run: a draw id and the version the caller saw. */
export const DrawCommandInputSchema = z.object({
  drawId: UuidSchema,
  expectedVersion: z.number().int().positive().optional(),
});
export type DrawCommandInput = z.input<typeof DrawCommandInputSchema>;

export const CancelDrawInputSchema = DrawCommandInputSchema.extend({
  reason: z.string().min(3).max(500),
});
export type CancelDrawInput = z.input<typeof CancelDrawInputSchema>;

export const ListDrawsInputSchema = PageInputSchema.extend({
  status: DrawStatusSchema.optional(),
  campaignId: UuidSchema.optional(),
});
export type ListDrawsInput = z.input<typeof ListDrawsInputSchema>;

export const DrawIdInputSchema = z.object({ drawId: UuidSchema });
export type DrawIdInput = z.input<typeof DrawIdInputSchema>;

export const AddFreeEntryInputSchema = z.object({
  drawId: UuidSchema,
  organizationId: UuidSchema,
  captchaToken: z.string().min(1).max(4000),
  ageConfirmed: z.boolean(),
  regionCode: z
    .string()
    .regex(/^[A-Za-z0-9]{2,3}$/)
    .nullable()
    .optional(),
  acceptTerms: z.literal(true),
  remoteIp: z.string().max(64).nullable().optional(),
});
export type AddFreeEntryInput = z.input<typeof AddFreeEntryInputSchema>;

const TierDtoSchema = TierInputSchema.extend({ id: UuidSchema });

/** The business view of a draw: everything except the seed, which only the proof ever reveals. */
export const DrawDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  campaignId: UuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  status: DrawStatusSchema,
  mode: DrawModeSchema,
  scheduledAt: IsoDateTimeSchema,
  entriesCloseAt: IsoDateTimeSchema,
  timezone: z.string(),
  entropy: z.object({ source: z.enum(ENTROPY_SOURCES), value: z.string() }),
  onePrizePerCustomer: z.boolean(),
  compliance: ComplianceSchema,
  tiers: z.array(TierDtoSchema),
  seedCommitmentHash: z.string().nullable(),
  committedEntryListHash: z.string().nullable(),
  committedEntryCount: z.number().int().nullable(),
  algorithmVersion: z.string(),
  committedAt: IsoDateTimeSchema.nullable(),
  completedAt: IsoDateTimeSchema.nullable(),
  cancelledAt: IsoDateTimeSchema.nullable(),
  cancelReason: z.string().nullable(),
  version: z.number().int(),
});
export type DrawDto = z.infer<typeof DrawDtoSchema>;

export const RevealStepSchema = z.object({
  step: z.number().int(),
  rank: z.number().int(),
  tierNo: z.number().int(),
  tierName: z.string(),
  prizeName: z.string(),
  maskedName: z.string(),
});

/** Public draw page: countdown, live reveal data and commitments; never the seed before completion. */
export const DrawPublicDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  organizationName: z.string(),
  campaignId: UuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  status: DrawStatusSchema,
  phase: z.enum(['preparing', 'open', 'entries_closed', 'live', 'completed', 'cancelled']),
  scheduledAt: IsoDateTimeSchema,
  entriesCloseAt: IsoDateTimeSchema,
  secondsToDraw: z.number().int(),
  secondsToEntriesClose: z.number().int(),
  entropy: z.object({ source: z.enum(ENTROPY_SOURCES), value: z.string() }),
  seedCommitmentHash: z.string().nullable(),
  committedEntryListHash: z.string().nullable(),
  algorithmVersion: z.string(),
  terms: z.string(),
  jurisdiction: z.string(),
  freeEntryEnabled: z.boolean(),
  tiers: z.array(
    z.object({
      tierNo: z.number().int(),
      name: z.string(),
      winnerCount: z.number().int(),
      prizeName: z.string(),
      prizeImageFileIds: z.array(UuidSchema),
    }),
  ),
  entryCount: z.number().int(),
  completedAt: IsoDateTimeSchema.nullable(),
  reveal: z.array(RevealStepSchema),
  verificationPath: z.string().nullable(),
});
export type DrawPublicDto = z.infer<typeof DrawPublicDtoSchema>;

const TicketSchema = z.object({
  entryId: z.string().regex(/^[0-9a-f-]{36}$/),
  participantKey: z.string().regex(/^[0-9a-f]{16}$/),
  weight: z.number().int().min(1).max(MAX_ENTRY_WEIGHT),
});

/** A full draw proof, as published and as accepted by the public verifier. */
export const DrawProofSchema = z.object({
  algorithmVersion: z.string().max(40),
  drawId: z.string().max(64),
  seedCommitmentHash: z.string().max(64),
  serverSeed: z.string().max(64),
  entropy: z.string().max(ENTROPY_MAX_LENGTH),
  committedEntryListHash: z.string().max(64),
  entryListHash: z.string().max(64),
  digest: z.string().max(64),
  onePrizePerParticipant: z.boolean(),
  tiers: z
    .array(
      z.object({
        tierNo: z.number().int(),
        winnerCount: z.number().int(),
        alternateCount: z.number().int(),
      }),
    )
    .max(20),
  entries: z.array(TicketSchema).max(1_000_000),
  excluded: z.array(TicketSchema.extend({ reason: z.string().max(40) })).max(1_000_000),
  results: z
    .array(
      z.object({
        rank: z.number().int(),
        entryId: z.string().max(36),
        participantKey: z.string().max(16),
        tierNo: z.number().int(),
        isAlternate: z.boolean(),
      }),
    )
    .max(200_000),
});
export type DrawProofDto = z.infer<typeof DrawProofSchema>;

export const DrawVerificationDtoSchema = z.object({
  valid: z.boolean(),
  checks: z.object({
    wellFormed: z.boolean(),
    seedCommitment: z.boolean(),
    committedEntryList: z.boolean(),
    entryList: z.boolean(),
    digest: z.boolean(),
    results: z.boolean(),
    publishedCommitments: z.boolean(),
  }),
});
export type DrawVerificationDto = z.infer<typeof DrawVerificationDtoSchema>;

export const GetDrawVerificationDtoSchema = z.object({
  proof: DrawProofSchema,
  verification: DrawVerificationDtoSchema,
});
export type GetDrawVerificationDto = z.infer<typeof GetDrawVerificationDtoSchema>;

export const VerifyDrawProofInputSchema = z.object({
  proof: DrawProofSchema,
  seedCommitmentHash: z.string().max(64).nullable().optional(),
  committedEntryListHash: z.string().max(64).nullable().optional(),
});
export type VerifyDrawProofInput = z.input<typeof VerifyDrawProofInputSchema>;

export const MyEntryDtoSchema = z.object({
  entryId: UuidSchema,
  organizationId: UuidSchema,
  organizationName: z.string(),
  campaignId: UuidSchema,
  drawId: UuidSchema.nullable(),
  drawName: z.string().nullable(),
  drawStatus: DrawStatusSchema.nullable(),
  scheduledAt: IsoDateTimeSchema.nullable(),
  source: z.enum(ENTRY_SOURCES),
  weight: z.number().int(),
  status: z.enum(ENTRY_STATUSES),
  ineligibleReason: z.enum(INELIGIBLE_REASONS).nullable(),
  createdAt: IsoDateTimeSchema,
});
export type MyEntryDto = z.infer<typeof MyEntryDtoSchema>;

export const DrawRunResultDtoSchema = z.object({
  draw: DrawDtoSchema,
  winners: z.number().int(),
  alternates: z.number().int(),
  unfilledPositions: z.number().int(),
  verificationPath: z.string(),
});
export type DrawRunResultDto = z.infer<typeof DrawRunResultDtoSchema>;
