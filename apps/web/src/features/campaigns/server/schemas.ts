import { z } from 'zod';
import {
  ACCOUNTING_TREATMENTS,
  CAMPAIGN_ACTIONS,
  ON_REFUND_POLICIES,
  STACKING_MODES,
  TEMPLATE_KEYS,
} from '@/features/rewards/model/contracts';
import { OrgSlugSchema } from '@/features/rewards/server/run';

/**
 * Server Action inputs of the campaign screens. They mirror the rewards contracts
 * (`CampaignSettingsInputSchema` and friends) for shape and size; the use cases validate meaning.
 */
const Uuid = z.uuid();
const IsoDateTime = z.iso.datetime({ offset: true });
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Cap = z.number().int().min(1).max(1_000_000_000).nullable();
const Ids = z.array(Uuid).max(200);

const ScheduleSchema = z.object({
  startsAt: IsoDateTime,
  endsAt: IsoDateTime.nullable().optional(),
  timezone: z.string().min(1).max(64).optional(),
  activeDays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
  activeHours: z.object({ from: Time, to: Time }).nullable().optional(),
});

export const CampaignSettingsSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().max(2000).nullable().optional(),
  terms: z.string().max(10_000).nullable().optional(),
  jurisdiction: z.string().regex(/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/).optional(),
  schedule: ScheduleSchema.optional(),
  budget: z
    .object({ amount: z.string().regex(/^\d{1,14}$/), currency: z.string().length(3) })
    .nullable()
    .optional(),
  issuanceCap: Cap.optional(),
  perCustomerLimit: Cap.optional(),
  perDayLimit: Cap.optional(),
  eligibility: z
    .object({
      branchIds: Ids.optional(),
      productIds: Ids.optional(),
      categoryIds: Ids.optional(),
      segmentIds: Ids.optional(),
    })
    .optional(),
  stacking: z.enum(STACKING_MODES).optional(),
  priority: z.number().int().min(-1000).max(1000).optional(),
  rules: z.unknown().optional(),
  accountingTreatment: z.enum(ACCOUNTING_TREATMENTS).optional(),
  onRefund: z.enum(ON_REFUND_POLICIES).optional(),
  noPurchaseRoute: z.boolean().optional(),
});

export const SaveCampaignSchema = z.union([
  z.object({
    orgSlug: OrgSlugSchema,
    campaignId: Uuid,
    expectedVersion: z.number().int().positive(),
    settings: CampaignSettingsSchema,
  }),
  z.object({
    orgSlug: OrgSlugSchema,
    templateKey: z.enum(TEMPLATE_KEYS).optional(),
    settings: CampaignSettingsSchema.extend({
      name: z.string().trim().min(2).max(120),
      schedule: ScheduleSchema,
    }),
  }),
]);

export const TransitionCampaignSchema = z.object({
  orgSlug: OrgSlugSchema,
  campaignId: Uuid,
  expectedVersion: z.number().int().positive(),
  event: z.enum(CAMPAIGN_ACTIONS),
});

export const ValidateRulesSchema = z.object({ orgSlug: OrgSlugSchema, rules: z.unknown() });

export const SimulateCampaignSchema = z.object({
  orgSlug: OrgSlugSchema,
  campaignId: Uuid,
  days: z.number().int().min(1).max(365),
  redemptionRateBasisPoints: z.number().int().min(0).max(10_000),
});
