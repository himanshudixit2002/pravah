import { z } from 'zod';
import { GAMES, MAX_SEGMENTS, ODDS_TOTAL_BP } from '../domain/instant-win/config';
import { PLAY_STATUSES } from '../domain/instant-win/play';
import { IsoDateTimeSchema, MoneyJsonSchema, NonNegativeMoneySchema, UuidSchema } from './common';

export const GameSchema = z.enum(GAMES);

export const SegmentInputSchema = z.object({
  label: z.string().min(1).max(40),
  prizeId: UuidSchema.nullable(),
  voucherValue: NonNegativeMoneySchema.nullable(),
  oddsBp: z.number().int().min(0).max(ODDS_TOTAL_BP),
});
export type SegmentInput = z.infer<typeof SegmentInputSchema>;

export const ConfigureInstantWinInputSchema = z.object({
  campaignId: UuidSchema,
  game: GameSchema,
  segments: z.array(SegmentInputSchema).min(2).max(MAX_SEGMENTS),
  budget: NonNegativeMoneySchema,
  playsCap: z.number().int().positive().nullable(),
  isActive: z.boolean(),
  expectedVersion: z.number().int().min(0).optional(),
});
export type ConfigureInstantWinInput = z.input<typeof ConfigureInstantWinInputSchema>;

export const InstantWinConfigDtoSchema = z.object({
  campaignId: UuidSchema,
  organizationId: UuidSchema,
  game: GameSchema,
  segments: z.array(SegmentInputSchema),
  budget: MoneyJsonSchema,
  spent: MoneyJsonSchema,
  remaining: MoneyJsonSchema,
  playsCap: z.number().int().nullable(),
  playsUsed: z.number().int(),
  isActive: z.boolean(),
  version: z.number().int(),
});
export type InstantWinConfigDto = z.infer<typeof InstantWinConfigDtoSchema>;

export const PlayIdInputSchema = z.object({ playId: UuidSchema });
export type PlayIdInput = z.input<typeof PlayIdInputSchema>;

/** What the client animates: segments in order and where to stop. Decided before this is returned. */
export const PlayRevealDtoSchema = z.object({
  playId: UuidSchema,
  game: GameSchema,
  segments: z.array(z.object({ label: z.string(), isWinning: z.boolean() })),
  winningSegmentIndex: z.number().int().min(0),
  outcome: z.enum(['win', 'lose']),
  prizeId: UuidSchema.nullable(),
  prizeName: z.string().nullable(),
  voucherValue: MoneyJsonSchema.nullable(),
  winnerId: UuidSchema.nullable(),
});
export type PlayRevealDto = z.infer<typeof PlayRevealDtoSchema>;

export const MyPlayDtoSchema = z.object({
  playId: UuidSchema,
  organizationId: UuidSchema,
  organizationName: z.string(),
  campaignId: UuidSchema,
  game: GameSchema.nullable(),
  status: z.enum(PLAY_STATUSES),
  outcome: z.enum(['win', 'lose']).nullable(),
  prizeName: z.string().nullable(),
  voucherValue: MoneyJsonSchema.nullable(),
  playedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type MyPlayDto = z.infer<typeof MyPlayDtoSchema>;
