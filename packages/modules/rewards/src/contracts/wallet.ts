import { z } from 'zod';
import { REWARD_TYPES } from '../domain/types';
import { WALLET_STATES } from '../domain/wallet';
import { DescriptionSchema, IsoDateTimeSchema, MoneyDtoSchema, UuidSchema } from './common';

/** One coupon or voucher in the customer's wallet (every business). */
export const WalletItemDtoSchema = z.object({
  kind: z.enum(['voucher', 'coupon']),
  id: UuidSchema,
  organizationId: UuidSchema,
  organizationName: z.string(),
  organizationSlug: z.string().nullable(),
  campaignId: UuidSchema,
  campaignName: z.string(),
  code: z.string(),
  state: z.enum(WALLET_STATES),
  value: MoneyDtoSchema.nullable(),
  giftId: UuidSchema.nullable(),
  tierKey: z.string().nullable(),
  issuedAt: IsoDateTimeSchema.nullable(),
  redeemedAt: IsoDateTimeSchema.nullable(),
  expiresAt: IsoDateTimeSchema.nullable(),
  usesLeft: z.number().int().nullable(),
  /** Present for active vouchers: the signed payload the business scans in store. */
  qrPayload: z.string().nullable(),
});
export type WalletItemDto = z.infer<typeof WalletItemDtoSchema>;

export const WalletDtoSchema = z.object({
  active: z.array(WalletItemDtoSchema),
  used: z.array(WalletItemDtoSchema),
  expired: z.array(WalletItemDtoSchema),
  revoked: z.array(WalletItemDtoSchema),
});
export type WalletDto = z.infer<typeof WalletDtoSchema>;

export const VoucherQrInputSchema = z.object({ voucherId: UuidSchema });
export type VoucherQrInput = z.input<typeof VoucherQrInputSchema>;

export const VoucherQrDtoSchema = z.object({
  voucherId: UuidSchema,
  payload: z.string(),
  code: z.string(),
  expiresAt: IsoDateTimeSchema.nullable(),
});
export type VoucherQrDto = z.infer<typeof VoucherQrDtoSchema>;

/** One reward of a grant, explained ("why did I get this?"). */
export const RewardGrantDtoSchema = z.object({
  id: UuidSchema,
  campaignId: UuidSchema,
  customerId: UuidSchema,
  ruleId: z.string(),
  rewardType: z.enum(REWARD_TYPES),
  sourceType: z.string(),
  sourceId: z.string().nullable(),
  voucherId: UuidSchema.nullable(),
  payload: z.record(z.string(), z.unknown()),
  grantedAt: IsoDateTimeSchema,
});
export type RewardGrantDto = z.infer<typeof RewardGrantDtoSchema>;

export const EvaluationTraceDtoSchema = z.object({
  traceId: UuidSchema,
  campaignId: UuidSchema,
  sourceType: z.string(),
  sourceId: z.string().nullable(),
  facts: z.record(z.string(), z.unknown()),
  trace: z.record(z.string(), z.unknown()),
  /** The matched rule's explanation, summarised for the customer. */
  summary: z.array(DescriptionSchema),
  evaluatedAt: IsoDateTimeSchema,
});
export type EvaluationTraceDto = z.infer<typeof EvaluationTraceDtoSchema>;

export const ExplainRewardInputSchema = z.object({ grantId: UuidSchema });
export type ExplainRewardInput = z.input<typeof ExplainRewardInputSchema>;

export const ExplainRewardDtoSchema = z.object({
  grant: RewardGrantDtoSchema,
  trace: EvaluationTraceDtoSchema.nullable(),
});
export type ExplainRewardDto = z.infer<typeof ExplainRewardDtoSchema>;
