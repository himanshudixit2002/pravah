import { z } from 'zod';
import { CAMPAIGN_LIMITS } from '../domain/campaign/settings';
import { TEMPLATE_KEYS } from '../domain/campaign/templates';
import {
  ACCOUNTING_TREATMENTS,
  CAMPAIGN_END_REASONS,
  CAMPAIGN_STATUSES,
  ON_REFUND_POLICIES,
  STACKING_MODES,
} from '../domain/types';
import {
  DescriptionSchema,
  IsoDateTimeSchema,
  MoneyDtoSchema,
  PageInputSchema,
  UuidSchema,
  pageOf,
} from './common';

const TimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'a time HH:MM');
const CapSchema = z.number().int().min(1).max(CAMPAIGN_LIMITS.capMax).nullable();
const IdListSchema = z.array(UuidSchema).max(CAMPAIGN_LIMITS.eligibilityMax);

export const ScheduleInputSchema = z.object({
  startsAt: IsoDateTimeSchema,
  endsAt: IsoDateTimeSchema.nullable().optional(),
  timezone: z.string().min(1).max(64).optional(),
  activeDays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
  activeHours: z.object({ from: TimeSchema, to: TimeSchema }).nullable().optional(),
});

export const EligibilityInputSchema = z.object({
  branchIds: IdListSchema.optional(),
  productIds: IdListSchema.optional(),
  categoryIds: IdListSchema.optional(),
  segmentIds: IdListSchema.optional(),
});

/**
 * The campaign builder's settings. On create, omitted fields come from the template (if any) and then
 * the defaults; on update, omitted fields keep their current value. `rules` is checked by the domain
 * rule validator (paths in `CAMPAIGN_INVALID` details point into the rules).
 */
export const CampaignSettingsInputSchema = z.object({
  name: z.string().trim().min(CAMPAIGN_LIMITS.nameMin).max(CAMPAIGN_LIMITS.nameMax).optional(),
  description: z.string().max(CAMPAIGN_LIMITS.descriptionMax).nullable().optional(),
  terms: z.string().max(CAMPAIGN_LIMITS.termsMax).nullable().optional(),
  jurisdiction: z.string().regex(/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/).optional(),
  schedule: ScheduleInputSchema.optional(),
  budget: MoneyDtoSchema.nullable().optional(),
  issuanceCap: CapSchema.optional(),
  perCustomerLimit: CapSchema.optional(),
  perDayLimit: CapSchema.optional(),
  eligibility: EligibilityInputSchema.optional(),
  stacking: z.enum(STACKING_MODES).optional(),
  priority: z.number().int().min(CAMPAIGN_LIMITS.minPriority).max(CAMPAIGN_LIMITS.maxPriority).optional(),
  rules: z.unknown().optional(),
  accountingTreatment: z.enum(ACCOUNTING_TREATMENTS).optional(),
  onRefund: z.enum(ON_REFUND_POLICIES).optional(),
  noPurchaseRoute: z.boolean().optional(),
});
export type CampaignSettingsInput = z.input<typeof CampaignSettingsInputSchema>;

export const CreateCampaignInputSchema = z.object({
  templateKey: z.enum(TEMPLATE_KEYS).optional(),
  settings: CampaignSettingsInputSchema.extend({
    name: z.string().trim().min(CAMPAIGN_LIMITS.nameMin).max(CAMPAIGN_LIMITS.nameMax),
    schedule: ScheduleInputSchema,
  }),
});
export type CreateCampaignInput = z.input<typeof CreateCampaignInputSchema>;

export const UpdateCampaignInputSchema = z.object({
  campaignId: UuidSchema,
  expectedVersion: z.number().int().positive(),
  settings: CampaignSettingsInputSchema,
});
export type UpdateCampaignInput = z.input<typeof UpdateCampaignInputSchema>;

export const CampaignRefInputSchema = z.object({ campaignId: UuidSchema });
export type CampaignRefInput = z.input<typeof CampaignRefInputSchema>;

export const CampaignTransitionInputSchema = z.object({
  campaignId: UuidSchema,
  expectedVersion: z.number().int().positive(),
});
export type CampaignTransitionInput = z.input<typeof CampaignTransitionInputSchema>;

export const ListCampaignsInputSchema = PageInputSchema.extend({
  status: z.enum(CAMPAIGN_STATUSES).optional(),
  search: z.string().trim().max(120).optional(),
});
export type ListCampaignsInput = z.input<typeof ListCampaignsInputSchema>;

export const CampaignDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  terms: z.string().nullable(),
  jurisdiction: z.string(),
  templateKey: z.string().nullable(),
  status: z.enum(CAMPAIGN_STATUSES),
  schedule: z.object({
    startsAt: IsoDateTimeSchema,
    endsAt: IsoDateTimeSchema.nullable(),
    timezone: z.string(),
    activeDays: z.array(z.number().int()),
    activeHours: z.object({ from: z.string(), to: z.string() }).nullable(),
  }),
  budget: MoneyDtoSchema.nullable(),
  spent: MoneyDtoSchema,
  issuanceCap: z.number().int().nullable(),
  issuedCount: z.number().int(),
  perCustomerLimit: z.number().int().nullable(),
  perDayLimit: z.number().int().nullable(),
  eligibility: z.object({
    branchIds: z.array(UuidSchema),
    productIds: z.array(UuidSchema),
    categoryIds: z.array(UuidSchema),
    segmentIds: z.array(UuidSchema),
  }),
  stacking: z.enum(STACKING_MODES),
  priority: z.number().int(),
  rules: z.unknown(),
  rulesVersion: z.number().int(),
  accountingTreatment: z.enum(ACCOUNTING_TREATMENTS),
  onRefund: z.enum(ON_REFUND_POLICIES),
  noPurchaseRoute: z.boolean(),
  currency: z.string(),
  version: z.number().int(),
  activatedAt: IsoDateTimeSchema.nullable(),
  endedAt: IsoDateTimeSchema.nullable(),
  endedReason: z.enum(CAMPAIGN_END_REASONS).nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type CampaignDto = z.infer<typeof CampaignDtoSchema>;
export const CampaignPageDtoSchema = pageOf(CampaignDtoSchema);
export type CampaignPageDto = z.infer<typeof CampaignPageDtoSchema>;

export const CampaignPreviewDtoSchema = z.object({
  campaignId: UuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  terms: z.string().nullable(),
  jurisdiction: z.string(),
  status: z.enum(CAMPAIGN_STATUSES),
  startsAt: IsoDateTimeSchema,
  endsAt: IsoDateTimeSchema.nullable(),
  timezone: z.string(),
  activeDays: z.array(z.number().int()),
  activeHours: z.object({ from: z.string(), to: z.string() }).nullable(),
  restrictedToBranches: z.boolean(),
  restrictedToItems: z.boolean(),
  restrictedToSegments: z.boolean(),
  perCustomerLimit: z.number().int().nullable(),
  noPurchaseRoute: z.boolean(),
  rules: z.array(
    z.object({
      ruleId: z.string(),
      name: z.string(),
      condition: DescriptionSchema,
      rewards: z.array(DescriptionSchema),
    }),
  ),
});
export type CampaignPreviewDto = z.infer<typeof CampaignPreviewDtoSchema>;

export const SimulateCampaignInputSchema = z.object({
  campaignId: UuidSchema,
  days: z.number().int().min(1).max(365).default(30),
  redemptionRateBasisPoints: z.number().int().min(0).max(10_000).default(4000),
});
export type SimulateCampaignInput = z.input<typeof SimulateCampaignInputSchema>;

export const SimulationDtoSchema = z.object({
  campaignId: UuidSchema,
  from: IsoDateTimeSchema,
  to: IsoDateTimeSchema,
  redemptionRateBasisPoints: z.number().int(),
  purchasesEvaluated: z.number().int(),
  purchasesMatched: z.number().int(),
  awards: z.number().int(),
  vouchers: z.number().int(),
  voucherValue: MoneyDtoSchema,
  drawEntries: z.number().int(),
  points: z.number().int(),
  instantWinPlays: z.number().int(),
  projectedCost: MoneyDtoSchema,
  expectedRedemptions: z.number().int(),
  expectedCost: MoneyDtoSchema,
  cappedBy: z.object({
    budget: z.number().int(),
    issuanceCap: z.number().int(),
    perCustomer: z.number().int(),
    perDay: z.number().int(),
  }),
  byRule: z.record(z.string(), z.number().int()),
  withoutCustomer: z.number().int(),
  truncated: z.boolean(),
});
export type SimulationDto = z.infer<typeof SimulationDtoSchema>;

export const CampaignAnalyticsDtoSchema = z.object({
  campaignId: UuidSchema,
  awards: z.number().int(),
  issued: z.number().int(),
  claimed: z.number().int(),
  redeemed: z.number().int(),
  expired: z.number().int(),
  revoked: z.number().int(),
  redemptionRateBasisPoints: z.number().int(),
  rewardCost: MoneyDtoSchema,
  attributedRevenue: MoneyDtoSchema,
  roiBasisPoints: z.number().int().nullable(),
  newCustomers: z.number().int(),
  returningCustomers: z.number().int(),
  byBranch: z.array(
    z.object({ branchId: UuidSchema.nullable(), redeemed: z.number().int(), rewardCost: MoneyDtoSchema }),
  ),
  funnel: z.array(z.object({ stage: z.enum(['issued', 'claimed', 'redeemed']), count: z.number().int() })),
});
export type CampaignAnalyticsDto = z.infer<typeof CampaignAnalyticsDtoSchema>;

export const TemplateDtoSchema = z.object({
  key: z.enum(TEMPLATE_KEYS),
  name: z.string(),
  description: z.string(),
  rules: z.unknown(),
  defaults: z.object({
    stacking: z.enum(STACKING_MODES),
    priority: z.number().int(),
    perCustomerLimit: z.number().int().nullable(),
    durationDays: z.number().int().nullable(),
  }),
});
export type TemplateDto = z.infer<typeof TemplateDtoSchema>;

export const ScheduleTickOutputSchema = z.object({
  activated: z.number().int(),
  ended: z.number().int(),
  skipped: z.number().int(),
});
export type ScheduleTickOutput = z.infer<typeof ScheduleTickOutputSchema>;
