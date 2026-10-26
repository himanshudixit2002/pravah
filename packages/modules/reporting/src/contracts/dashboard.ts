import { z } from 'zod';
import { CAMPAIGN_STATUSES } from '../domain/campaigns';
import { SERIES_GRANULARITIES } from '../domain/read-models';
import {
  BasisPointsDtoSchema,
  BranchFilterSchema,
  DayRangeDtoSchema,
  IsoInstantSchema,
  LocalDateSchema,
  MoneyDtoSchema,
  QuantityDtoSchema,
  RangeInputShape,
} from './common';

export const RANKING_MAX_LIMIT = 50;
export const LIST_MAX_LIMIT = 50;

// ----------------------------------------------------------------------------- sales trend

export const GetSalesTrendInputSchema = z.object({
  ...RangeInputShape,
  branchId: BranchFilterSchema,
  granularity: z.enum(SERIES_GRANULARITIES).default('day'),
});
export type GetSalesTrendInput = z.input<typeof GetSalesTrendInputSchema>;

export const SalesTrendPointDtoSchema = z.object({
  start: LocalDateSchema,
  netSales: MoneyDtoSchema,
  collected: MoneyDtoSchema,
  refunds: MoneyDtoSchema,
  invoiceCount: z.number().int(),
  orderCount: z.number().int(),
});

export const SalesTrendDtoSchema = z.object({
  range: DayRangeDtoSchema,
  granularity: z.enum(SERIES_GRANULARITIES),
  currency: z.string().length(3),
  points: z.array(SalesTrendPointDtoSchema),
});
export type SalesTrendDto = z.infer<typeof SalesTrendDtoSchema>;

// ----------------------------------------------------------------------------- rankings

export const GetRankingInputSchema = z.object({
  ...RangeInputShape,
  branchId: BranchFilterSchema,
  limit: z.number().int().min(1).max(RANKING_MAX_LIMIT).default(10),
});
export type GetRankingInput = z.input<typeof GetRankingInputSchema>;

export const TopProductsDtoSchema = z.object({
  range: DayRangeDtoSchema,
  currency: z.string().length(3),
  total: MoneyDtoSchema,
  items: z.array(
    z.object({
      productId: z.uuid(),
      variantId: z.uuid().nullable(),
      label: z.string(),
      quantity: QuantityDtoSchema,
      revenue: MoneyDtoSchema,
      shareBasisPoints: BasisPointsDtoSchema,
    }),
  ),
});
export type TopProductsDto = z.infer<typeof TopProductsDtoSchema>;

export const TopCustomersDtoSchema = z.object({
  range: DayRangeDtoSchema,
  currency: z.string().length(3),
  total: MoneyDtoSchema,
  items: z.array(
    z.object({
      customerId: z.uuid(),
      invoiceCount: z.number().int(),
      revenue: MoneyDtoSchema,
      shareBasisPoints: BasisPointsDtoSchema,
    }),
  ),
});
export type TopCustomersDto = z.infer<typeof TopCustomersDtoSchema>;

// ----------------------------------------------------------------------------- lists

export const GetLowStockInputSchema = z.object({
  branchId: BranchFilterSchema,
  limit: z.number().int().min(1).max(LIST_MAX_LIMIT).default(10),
});
export type GetLowStockInput = z.input<typeof GetLowStockInputSchema>;

export const LowStockDtoSchema = z.object({
  items: z.array(
    z.object({
      locationId: z.uuid(),
      productId: z.uuid(),
      variantId: z.uuid().nullable(),
      onHand: QuantityDtoSchema,
      estimatedOnHand: QuantityDtoSchema,
      reorderLevel: QuantityDtoSchema,
      stockOut: z.boolean(),
      alertedAt: IsoInstantSchema,
    }),
  ),
});
export type LowStockDto = z.infer<typeof LowStockDtoSchema>;

export const ListLimitInputSchema = z.object({
  limit: z.number().int().min(1).max(LIST_MAX_LIMIT).default(5),
});
export type ListLimitInput = z.input<typeof ListLimitInputSchema>;

export const CampaignSummaryDtoSchema = z.object({
  campaignId: z.uuid(),
  name: z.string().nullable(),
  status: z.enum(CAMPAIGN_STATUSES).nullable(),
  startsAt: IsoInstantSchema.nullable(),
  endsAt: IsoInstantSchema.nullable(),
  issued: z.number().int(),
  redeemed: z.number().int(),
  redemptionRateBasisPoints: BasisPointsDtoSchema,
  rewardCost: MoneyDtoSchema.nullable(),
  attributedRevenue: MoneyDtoSchema.nullable(),
  roiBasisPoints: BasisPointsDtoSchema,
});
export type CampaignSummaryDto = z.infer<typeof CampaignSummaryDtoSchema>;

export const ActiveCampaignsDtoSchema = z.object({ items: z.array(CampaignSummaryDtoSchema) });
export type ActiveCampaignsDto = z.infer<typeof ActiveCampaignsDtoSchema>;

export const UpcomingDrawsDtoSchema = z.object({
  items: z.array(
    z.object({
      drawId: z.uuid(),
      campaignId: z.uuid().nullable(),
      scheduledAt: IsoInstantSchema,
      entries: z.number().int(),
      participants: z.number().int(),
    }),
  ),
});
export type UpcomingDrawsDto = z.infer<typeof UpcomingDrawsDtoSchema>;

// ----------------------------------------------------------------------------- tasks and alerts

export const TASK_KINDS = [
  'orders_to_confirm',
  'orders_to_fulfil',
  'claims_to_review',
  'low_stock',
  'stock_out',
] as const;

export const GetTasksAndAlertsInputSchema = z.object({ branchId: BranchFilterSchema });
export type GetTasksAndAlertsInput = z.input<typeof GetTasksAndAlertsInputSchema>;
