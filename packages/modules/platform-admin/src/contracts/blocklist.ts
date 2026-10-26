import { z } from 'zod';
import { BLOCKLIST_KINDS } from '../domain/blocklist';
import {
  IsoDateTimeSchema,
  PageInputShape,
  ReasonSchema,
  UuidSchema,
  pageDtoSchema,
} from './common';

export const BlocklistKindSchema = z.enum(BLOCKLIST_KINDS);

export const BlocklistEntryDtoSchema = z.object({
  id: UuidSchema,
  kind: BlocklistKindSchema,
  value: z.string(),
  reason: z.string(),
  addedBy: UuidSchema.nullable(),
  expiresAt: IsoDateTimeSchema.nullable(),
  riskSignalId: UuidSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  /** False once `expiresAt` has passed (kept for the record, no longer matching). */
  active: z.boolean(),
});
export type BlocklistEntryDto = z.infer<typeof BlocklistEntryDtoSchema>;

export const BlocklistPageDtoSchema = pageDtoSchema(BlocklistEntryDtoSchema);
export type BlocklistPageDto = z.infer<typeof BlocklistPageDtoSchema>;

export const AddToBlocklistInputSchema = z.object({
  kind: BlocklistKindSchema,
  /** Raw value; normalised server-side (E.164 phone, lower-case email, canonical IP, ...). */
  value: z.string().min(1).max(320),
  reason: ReasonSchema,
  expiresAt: IsoDateTimeSchema.nullable().optional(),
});
export type AddToBlocklistInput = z.input<typeof AddToBlocklistInputSchema>;

export const RemoveFromBlocklistInputSchema = z.object({
  entryId: UuidSchema,
  reason: ReasonSchema,
});
export type RemoveFromBlocklistInput = z.input<typeof RemoveFromBlocklistInputSchema>;

export const ListBlocklistInputSchema = z.object({
  kind: BlocklistKindSchema.optional(),
  query: z.string().trim().max(100).optional(),
  includeExpired: z.boolean().default(false),
  ...PageInputShape,
});
export type ListBlocklistInput = z.input<typeof ListBlocklistInputSchema>;

/** The anti-fraud lookup across a process boundary (edge functions, the mobile claim flow). */
export const BlocklistCandidateSchema = z.object({
  kind: BlocklistKindSchema,
  value: z.string().min(1).max(320),
});
export const BlocklistLookupInputSchema = z.object({
  candidates: z.array(BlocklistCandidateSchema).min(1).max(20),
});
export type BlocklistLookupInput = z.input<typeof BlocklistLookupInputSchema>;

export const BlocklistMatchDtoSchema = z.object({
  entryId: UuidSchema,
  kind: BlocklistKindSchema,
  value: z.string(),
  reason: z.string(),
  expiresAt: IsoDateTimeSchema.nullable(),
});
export type BlocklistMatchDto = z.infer<typeof BlocklistMatchDtoSchema>;
