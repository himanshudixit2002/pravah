import { z } from 'zod';
import { LEDGER_KINDS } from '../domain/loyalty/ledger';
import { MAX_TIERS, TIER_KEY_PATTERN, VOID_POLICIES } from '../domain/loyalty/program';
import {
  IdempotencyKeySchema,
  IsoDateTimeSchema,
  MoneyJsonSchema,
  NonNegativeMoneySchema,
  PageInputSchema,
  UuidSchema,
} from './common';

export const TierDefinitionSchema = z.object({
  key: z.string().regex(TIER_KEY_PATTERN),
  name: z.string().min(1).max(40),
  threshold: z.number().int().min(0),
  earnMultiplierBp: z.number().int().min(10_000).max(50_000),
  perks: z.array(z.string().min(1).max(120)).max(20),
});
export type TierDefinitionDto = z.infer<typeof TierDefinitionSchema>;

export const ReferralSettingsSchema = z.object({
  enabled: z.boolean(),
  minQualifyingInvoice: NonNegativeMoneySchema,
  maxReferralsPerReferrer: z.number().int().positive().nullable(),
  deviceReuseLimit: z.number().int().min(1).max(1000),
  velocityWindowDays: z.number().int().min(1).max(365),
});

export const ConfigureLoyaltyInputSchema = z.object({
  earnRateBp: z.number().int().min(0).max(1_000_000),
  visitPoints: z.number().int().min(0).max(100_000),
  minSpend: NonNegativeMoneySchema,
  redeemValuePerPoint: NonNegativeMoneySchema,
  minRedeemPoints: z.number().int().min(0),
  tiers: z.array(TierDefinitionSchema).max(MAX_TIERS),
  expiryMonths: z.number().int().min(1).max(120).nullable(),
  voidPolicy: z.enum(VOID_POLICIES),
  referral: ReferralSettingsSchema,
  isActive: z.boolean(),
  expectedVersion: z.number().int().min(0).optional(),
});
export type ConfigureLoyaltyInput = z.input<typeof ConfigureLoyaltyInputSchema>;

export const LoyaltyProgramDtoSchema = ConfigureLoyaltyInputSchema.omit({
  expectedVersion: true,
}).extend({
  organizationId: UuidSchema,
  version: z.number().int(),
});
export type LoyaltyProgramDto = z.infer<typeof LoyaltyProgramDtoSchema>;

export const RedeemPointsInputSchema = z.object({
  customerId: UuidSchema.optional(),
  organizationId: UuidSchema.optional(),
  points: z.number().int().positive(),
  invoiceId: UuidSchema.nullable().optional(),
  reference: z.string().max(120).nullable().optional(),
  idempotencyKey: IdempotencyKeySchema,
});
export type RedeemPointsInput = z.input<typeof RedeemPointsInputSchema>;

export const LedgerEntryDtoSchema = z.object({
  id: UuidSchema,
  customerId: UuidSchema,
  delta: z.number().int(),
  balanceAfter: z.number().int(),
  kind: z.enum(LEDGER_KINDS),
  sourceType: z.string(),
  sourceId: z.string().nullable(),
  sourceInvoiceId: UuidSchema.nullable(),
  expiresAt: IsoDateTimeSchema.nullable(),
  at: IsoDateTimeSchema,
});
export type LedgerEntryDto = z.infer<typeof LedgerEntryDtoSchema>;

export const RedeemResultDtoSchema = z.object({
  entry: LedgerEntryDtoSchema.nullable(),
  points: z.number().int(),
  value: MoneyJsonSchema,
  balance: z.number().int(),
  replayed: z.boolean(),
});
export type RedeemResultDto = z.infer<typeof RedeemResultDtoSchema>;

export const LoyaltySummaryInputSchema = z.object({
  organizationId: UuidSchema,
  customerId: UuidSchema.optional(),
});
export type LoyaltySummaryInput = z.input<typeof LoyaltySummaryInputSchema>;

export const LoyaltySummaryDtoSchema = z.object({
  organizationId: UuidSchema,
  customerId: UuidSchema,
  balance: z.number().int(),
  balanceValue: MoneyJsonSchema,
  lifetimePoints: z.number().int(),
  tier: TierDefinitionSchema.nullable(),
  nextTier: TierDefinitionSchema.nullable(),
  pointsToNextTier: z.number().int(),
  progressBp: z.number().int().min(0).max(10_000),
  expiringSoon: z.array(z.object({ points: z.number().int(), expiresAt: IsoDateTimeSchema })),
  programActive: z.boolean(),
});
export type LoyaltySummaryDto = z.infer<typeof LoyaltySummaryDtoSchema>;

export const ListLedgerInputSchema = PageInputSchema.extend({ customerId: UuidSchema });
export type ListLedgerInput = z.input<typeof ListLedgerInputSchema>;

export const ExpirePointsReportDtoSchema = z.object({
  accounts: z.number().int(),
  entries: z.number().int(),
  points: z.number().int(),
});
export type ExpirePointsReportDto = z.infer<typeof ExpirePointsReportDtoSchema>;
