import { z } from 'zod';
import { CAMPAIGN_STATUSES, type FUNNEL_COUNTERS } from '../domain/campaigns';
import {
  SEARCH_KINDS,
  SEARCH_MAX_LIMIT,
  SEARCH_QUERY_MAX,
  SEARCH_QUERY_MIN,
} from '../domain/search';
import {
  BasisPointsDtoSchema,
  DayRangeDtoSchema,
  IntegerStringSchema,
  IsoInstantSchema,
  LocalDateSchema,
  MoneyDtoSchema,
} from './common';

// ----------------------------------------------------------------------------- campaign analytics

export const GetCampaignAnalyticsInputSchema = z.object({ campaignId: z.uuid() });
export type GetCampaignAnalyticsInput = z.input<typeof GetCampaignAnalyticsInputSchema>;

export const CampaignAnalyticsDtoSchema = z.object({
  campaignId: z.uuid(),
  name: z.string().nullable(),
  templateKey: z.string().nullable(),
  status: z.enum(CAMPAIGN_STATUSES).nullable(),
  startsAt: IsoInstantSchema.nullable(),
  endsAt: IsoInstantSchema.nullable(),
  currency: z.string().length(3),
  counters: z.object({
    rewardsGranted: z.number().int(),
    issued: z.number().int(),
    claimsSubmitted: z.number().int(),
    claimed: z.number().int(),
    claimsRejected: z.number().int(),
    redeemed: z.number().int(),
    couponRedemptions: z.number().int(),
    expired: z.number().int(),
    revoked: z.number().int(),
  }) satisfies z.ZodType<Record<(typeof FUNNEL_COUNTERS)[number], number>>,
  funnel: z.array(
    z.object({ stage: z.enum(['issued', 'claimed', 'redeemed']), count: z.number().int() }),
  ),
  redemptionRateBasisPoints: BasisPointsDtoSchema,
  rewardCost: MoneyDtoSchema,
  attributedRevenue: MoneyDtoSchema,
  roiBasisPoints: BasisPointsDtoSchema,
  newCustomers: z.number().int(),
  returningCustomers: z.number().int(),
  byBranch: z.array(
    z.object({
      branchId: z.uuid().nullable(),
      redeemed: z.number().int(),
      rewardCost: MoneyDtoSchema,
    }),
  ),
});
export type CampaignAnalyticsDto = z.infer<typeof CampaignAnalyticsDtoSchema>;

// ----------------------------------------------------------------------------- platform analytics

/** A year at most: the admin chart, not an export. */
export const PLATFORM_MAX_DAYS = 366;

export const GetPlatformAnalyticsInputSchema = z.object({
  from: LocalDateSchema,
  to: LocalDateSchema,
});
export type GetPlatformAnalyticsInput = z.input<typeof GetPlatformAnalyticsInputSchema>;

export const PlatformDayDtoSchema = z.object({
  day: LocalDateSchema,
  signups: z.number().int(),
  newOrgs: z.number().int(),
  activeOrgs: z.number().int(),
  invoices: z.number().int(),
  gmv: IntegerStringSchema,
  campaignsActive: z.number().int(),
  campaignsActivated: z.number().int(),
  vouchersIssued: z.number().int(),
  vouchersRedeemed: z.number().int(),
  onlinePayments: IntegerStringSchema,
  billingRevenue: IntegerStringSchema,
  mrr: IntegerStringSchema,
});

export const PlatformAnalyticsDtoSchema = z.object({
  range: DayRangeDtoSchema,
  currency: z.string().length(3),
  days: z.array(PlatformDayDtoSchema),
  totals: z.object({
    signups: z.number().int(),
    newOrgs: z.number().int(),
    invoices: z.number().int(),
    gmv: MoneyDtoSchema,
    vouchersIssued: z.number().int(),
    vouchersRedeemed: z.number().int(),
    onlinePayments: MoneyDtoSchema,
    billingRevenue: MoneyDtoSchema,
  }),
  activeOrganizations: z.number().int(),
  currentMrr: MoneyDtoSchema,
  payingSubscriptions: z.number().int(),
});
export type PlatformAnalyticsDto = z.infer<typeof PlatformAnalyticsDtoSchema>;

// ----------------------------------------------------------------------------- search

export const DashboardSearchInputSchema = z.object({
  q: z
    .string()
    .min(SEARCH_QUERY_MIN)
    .max(SEARCH_QUERY_MAX * 2),
  kinds: z.array(z.enum(SEARCH_KINDS)).min(1).optional(),
  limit: z.number().int().min(1).max(SEARCH_MAX_LIMIT).default(20),
});
export type DashboardSearchInput = z.input<typeof DashboardSearchInputSchema>;

export const DashboardSearchDtoSchema = z.object({
  query: z.string(),
  hits: z.array(
    z.object({
      kind: z.enum(SEARCH_KINDS),
      id: z.uuid(),
      title: z.string(),
      subtitle: z.string().nullable(),
      score: z.number().min(0).max(1),
    }),
  ),
});
export type DashboardSearchDto = z.infer<typeof DashboardSearchDtoSchema>;

// ----------------------------------------------------------------------------- maintenance

export const RefreshReadModelsInputSchema = z.object({ day: LocalDateSchema.optional() });
export type RefreshReadModelsInput = z.input<typeof RefreshReadModelsInputSchema>;

export const RefreshReportDtoSchema = z.object({
  day: LocalDateSchema,
  agingSnapshots: z.number().int(),
  campaignsRefreshed: z.number().int(),
  prunedStockDeltas: z.number().int(),
});
export type RefreshReportDto = z.infer<typeof RefreshReportDtoSchema>;
