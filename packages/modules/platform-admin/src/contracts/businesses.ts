import { z } from 'zod';
import { BUSINESS_STATUSES } from '../domain/business';
import { AdminActionDtoSchema } from './operations';
import {
  IsoDateTimeSchema,
  PageInputShape,
  ReasonSchema,
  UuidSchema,
  pageDtoSchema,
} from './common';
import { VerificationRequestDtoSchema } from './verification';

export const BusinessStatusSchema = z.enum(BUSINESS_STATUSES);
const PlanCodeSchema = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/);

export const SearchBusinessesInputSchema = z.object({
  query: z.string().trim().max(120).optional(),
  status: BusinessStatusSchema.optional(),
  planCode: PlanCodeSchema.optional(),
  verified: z.boolean().optional(),
  businessType: z.string().trim().min(2).max(40).optional(),
  ...PageInputShape,
});
export type SearchBusinessesInput = z.input<typeof SearchBusinessesInputSchema>;

export const BusinessSummaryDtoSchema = z.object({
  id: UuidSchema,
  slug: z.string(),
  displayName: z.string(),
  legalName: z.string(),
  status: BusinessStatusSchema,
  planCode: z.string(),
  businessType: z.string(),
  categoryKeys: z.array(z.string()),
  gstin: z.string().nullable(),
  verifiedAt: IsoDateTimeSchema.nullable(),
  ownerUserId: UuidSchema,
  ownerName: z.string().nullable(),
  ownerEmail: z.string().nullable(),
  ownerPhone: z.string().nullable(),
  memberCount: z.number().int().nonnegative(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type BusinessSummaryDto = z.infer<typeof BusinessSummaryDtoSchema>;

export const BusinessPageDtoSchema = pageDtoSchema(BusinessSummaryDtoSchema);
export type BusinessPageDto = z.infer<typeof BusinessPageDtoSchema>;

export const BusinessPlanDtoSchema = z.object({
  planCode: z.string(),
  status: z.string(),
  billingCycle: z.string(),
  currentPeriodEnd: IsoDateTimeSchema,
  trialEndsAt: IsoDateTimeSchema.nullable(),
  overrideReason: z.string().nullable(),
});
export type BusinessPlanDto = z.infer<typeof BusinessPlanDtoSchema>;

export const UsageMeterDtoSchema = z.object({
  key: z.string(),
  limit: z.number().int().nullable(),
  used: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative().nullable(),
});
export type UsageMeterDto = z.infer<typeof UsageMeterDtoSchema>;

export const GetBusinessDetailInputSchema = z.object({ organizationId: UuidSchema });
export type GetBusinessDetailInput = z.input<typeof GetBusinessDetailInputSchema>;

/** The detail drawer: status, plan, usage, verification history and recent admin actions. */
export const BusinessDetailDtoSchema = z.object({
  business: BusinessSummaryDtoSchema,
  branchCount: z.number().int().nonnegative(),
  suspendedMemberCount: z.number().int().nonnegative(),
  pendingVerificationId: UuidSchema.nullable(),
  openModerationCases: z.number().int().nonnegative(),
  openRiskSignals: z.number().int().nonnegative(),
  closureRequestedAt: IsoDateTimeSchema.nullable(),
  suspensionReason: z.string().nullable(),
  plan: BusinessPlanDtoSchema.nullable(),
  usage: z.array(UsageMeterDtoSchema),
  verifications: z.array(VerificationRequestDtoSchema),
  recentActions: z.array(AdminActionDtoSchema),
});
export type BusinessDetailDto = z.infer<typeof BusinessDetailDtoSchema>;

export const SuspendBusinessInputSchema = z.object({
  organizationId: UuidSchema,
  reason: ReasonSchema,
});
export type SuspendBusinessInput = z.input<typeof SuspendBusinessInputSchema>;

export const ReactivateBusinessInputSchema = z.object({
  organizationId: UuidSchema,
  reason: ReasonSchema,
});
export type ReactivateBusinessInput = z.input<typeof ReactivateBusinessInputSchema>;

export const OverridePlanInputSchema = z.object({
  organizationId: UuidSchema,
  planCode: PlanCodeSchema,
  reason: ReasonSchema,
  billingCycle: z.enum(['month', 'year']).nullable().default(null),
});
export type OverridePlanInput = z.input<typeof OverridePlanInputSchema>;
