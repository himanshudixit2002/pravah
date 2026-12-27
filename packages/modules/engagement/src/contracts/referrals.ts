import { z } from 'zod';
import { FRAUD_FLAGS } from '../domain/referral/fraud';
import { REFERRAL_STATUSES } from '../domain/referral/referral';
import { IsoDateTimeSchema, PageInputSchema, UuidSchema } from './common';

export const ReferralStatusSchema = z.enum(REFERRAL_STATUSES);

/** A customer asks for their own code (`customerId` absent) or a member creates one for a customer. */
export const CreateReferralCodeInputSchema = z.object({
  organizationId: UuidSchema,
  customerId: UuidSchema.optional(),
  deviceId: z.string().min(1).max(200).nullable().optional(),
});
export type CreateReferralCodeInput = z.input<typeof CreateReferralCodeInputSchema>;

export const ReferralLinkDtoSchema = z.object({
  codeId: UuidSchema,
  organizationId: UuidSchema,
  customerId: UuidSchema,
  code: z.string(),
  link: z.string(),
  createdAt: IsoDateTimeSchema,
});
export type ReferralLinkDto = z.infer<typeof ReferralLinkDtoSchema>;

export const GetReferralLinkInputSchema = z.object({
  organizationId: UuidSchema,
  customerId: UuidSchema.optional(),
});
export type GetReferralLinkInput = z.input<typeof GetReferralLinkInputSchema>;

/** At signup or first purchase: the referred customer (own account, or named by a member at POS). */
export const ApplyReferralInputSchema = z.object({
  code: z.string().min(4).max(20),
  organizationId: UuidSchema,
  referredCustomerId: UuidSchema.optional(),
  deviceId: z.string().min(1).max(200).nullable().optional(),
});
export type ApplyReferralInput = z.input<typeof ApplyReferralInputSchema>;

export const ReferralDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  referrerCustomerId: UuidSchema,
  referredCustomerId: UuidSchema,
  status: ReferralStatusSchema,
  qualifyingInvoiceId: UuidSchema.nullable(),
  fraudFlags: z.array(z.enum(FRAUD_FLAGS)),
  rejectReason: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
  qualifiedAt: IsoDateTimeSchema.nullable(),
  rewardedAt: IsoDateTimeSchema.nullable(),
});
export type ReferralDto = z.infer<typeof ReferralDtoSchema>;

export const ListReferralsInputSchema = PageInputSchema.extend({
  status: ReferralStatusSchema.optional(),
});
export type ListReferralsInput = z.input<typeof ListReferralsInputSchema>;
