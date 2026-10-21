import { z } from 'zod';
import { defineEvent } from '../envelope';
import { IsoDateTimeSchema, MoneySchema, UuidSchema } from '../schemas';

export const DrawScheduled = defineEvent(
  'DrawScheduled',
  1,
  z.object({
    organizationId: UuidSchema,
    drawId: UuidSchema,
    campaignId: UuidSchema,
    scheduledAt: IsoDateTimeSchema,
    seedCommitmentHash: z.string(),
    entryListHash: z.string().nullable(),
  }),
);

export const DrawCompleted = defineEvent(
  'DrawCompleted',
  1,
  z.object({
    organizationId: UuidSchema,
    drawId: UuidSchema,
    campaignId: UuidSchema,
    completedAt: IsoDateTimeSchema,
    entryCount: z.number().int().nonnegative(),
    winners: z.array(
      z.object({
        winnerId: UuidSchema,
        entryId: UuidSchema,
        customerId: UuidSchema,
        prizeTierId: UuidSchema,
        prizeId: UuidSchema.nullable(),
        rank: z.number().int().positive(),
        isAlternate: z.boolean(),
      }),
    ),
    verificationPath: z.string(),
  }),
);

export const WinnerAnnounced = defineEvent(
  'WinnerAnnounced',
  1,
  z.object({
    organizationId: UuidSchema,
    drawId: UuidSchema,
    winnerId: UuidSchema,
    customerId: UuidSchema,
    prizeId: UuidSchema.nullable(),
    prizeName: z.string(),
    claimDeadline: IsoDateTimeSchema.nullable(),
  }),
);

export const PrizeClaimed = defineEvent(
  'PrizeClaimed',
  1,
  z.object({
    organizationId: UuidSchema,
    winnerId: UuidSchema,
    customerId: UuidSchema,
    prizeId: UuidSchema,
    fulfilmentMethod: z.enum(['pickup', 'delivery']),
    claimedAt: IsoDateTimeSchema,
  }),
);

/** Prize handed over. Accounting posts promotional expense against inventory or cash. */
export const PrizeFulfilled = defineEvent(
  'PrizeFulfilled',
  1,
  z.object({
    organizationId: UuidSchema,
    winnerId: UuidSchema,
    customerId: UuidSchema,
    prizeId: UuidSchema,
    value: MoneySchema,
    costSource: z.enum(['inventory', 'cash', 'voucher']),
    productId: UuidSchema.nullable(),
    fulfilledAt: IsoDateTimeSchema,
  }),
);

export const InstantWinPlayed = defineEvent(
  'InstantWinPlayed',
  1,
  z.object({
    organizationId: UuidSchema,
    playId: UuidSchema,
    campaignId: UuidSchema,
    customerId: UuidSchema,
    game: z.enum(['scratch_card', 'spin_wheel']),
    outcome: z.enum(['win', 'lose']),
    prizeId: UuidSchema.nullable(),
    voucherId: UuidSchema.nullable(),
    playedAt: IsoDateTimeSchema,
  }),
);

export const PointsEarned = defineEvent(
  'PointsEarned',
  1,
  z.object({
    organizationId: UuidSchema,
    customerId: UuidSchema,
    entryId: UuidSchema,
    points: z.number().int().positive(),
    sourceType: z.string(),
    sourceId: UuidSchema.nullable(),
    balance: z.number().int(),
    expiresAt: IsoDateTimeSchema.nullable(),
  }),
);

export const PointsRedeemed = defineEvent(
  'PointsRedeemed',
  1,
  z.object({
    organizationId: UuidSchema,
    customerId: UuidSchema,
    entryId: UuidSchema,
    points: z.number().int().positive(),
    value: MoneySchema,
    invoiceId: UuidSchema.nullable(),
    balance: z.number().int(),
  }),
);

export const PointsExpired = defineEvent(
  'PointsExpired',
  1,
  z.object({
    organizationId: UuidSchema,
    customerId: UuidSchema,
    entryId: UuidSchema,
    points: z.number().int().positive(),
    balance: z.number().int(),
  }),
);

export const LoyaltyTierChanged = defineEvent(
  'LoyaltyTierChanged',
  1,
  z.object({
    organizationId: UuidSchema,
    customerId: UuidSchema,
    fromTierKey: z.string().nullable(),
    toTierKey: z.string(),
    reason: z.enum(['points', 'reward', 'manual']),
  }),
);

export const ReferralCompleted = defineEvent(
  'ReferralCompleted',
  1,
  z.object({
    organizationId: UuidSchema,
    referralId: UuidSchema,
    referrerCustomerId: UuidSchema,
    referredCustomerId: UuidSchema,
    qualifyingInvoiceId: UuidSchema.nullable(),
  }),
);

export const engagementEvents = {
  DrawScheduled,
  DrawCompleted,
  WinnerAnnounced,
  PrizeClaimed,
  PrizeFulfilled,
  InstantWinPlayed,
  PointsEarned,
  PointsRedeemed,
  PointsExpired,
  LoyaltyTierChanged,
  ReferralCompleted,
} as const;
