import { asId } from '@pravah/kernel';
import { z } from 'zod';
import { LocalDateSchema } from '../../contracts/common';
import { WidgetPlacementSchema } from '../../contracts/layouts';
import { AGING_KINDS } from '../../domain/aging';
import { CAMPAIGN_STATUSES } from '../../domain/campaigns';
import { DRAW_STATUSES } from '../../domain/draws';
import { BILLING_CYCLES } from '../../domain/platform';
import { EXPORT_STATUSES } from '../../domain/report-export';
import { REPORT_CADENCES, REPORT_FORMATS, RUN_STATUSES } from '../../domain/schedule';
import { SEARCH_KINDS } from '../../domain/search';

/**
 * Zod schemas of what Postgres returns: table rows through PostgREST and the jsonb results of the
 * read functions. Money and quantities may arrive as JSON numbers (bigint columns) or strings
 * (the functions cast them to text); both parse to bigint.
 */
export const MinorSchema = z
  .union([z.string().regex(/^-?\d+$/), z.number().int()])
  .transform((value) => BigInt(value));
export const CountSchema = z
  .union([z.number().int(), z.string().regex(/^-?\d+$/)])
  .transform((value) => Number(value));
export const InstantSchema = z
  .string()
  .refine((value) => !Number.isNaN(new Date(value).getTime()), 'not a timestamp')
  .transform((value) => new Date(value));

export const ApplyOutcomeSchema = z.enum(['applied', 'duplicate']);

export const SalesJsonSchema = z.object({
  invoice_count: CountSchema,
  subtotal_minor: MinorSchema,
  discount_minor: MinorSchema,
  tax_minor: MinorSchema,
  total_minor: MinorSchema,
  credit_notes_minor: MinorSchema,
  credit_notes_taxable_minor: MinorSchema,
  collected_minor: MinorSchema,
  refunds_minor: MinorSchema,
  order_count: CountSchema,
  order_value_minor: MinorSchema,
});

export const CostsJsonSchema = z.object({
  expenses_minor: MinorSchema,
  expense_tax_minor: MinorSchema,
  bill_expenses_minor: MinorSchema,
  purchases_minor: MinorSchema,
  cogs_minor: MinorSchema,
  promo_cost_minor: MinorSchema,
});

const KpiRangeSchema = SalesJsonSchema.extend({
  costs: CostsJsonSchema.nullable(),
  new_customers: CountSchema.nullable(),
});

export const KpisResultSchema = z.object({
  currency: z.string().length(3).nullable(),
  current: KpiRangeSchema,
  previous: KpiRangeSchema,
  series: z.array(
    z.object({
      day: LocalDateSchema,
      net_sales_minor: MinorSchema,
      collected_minor: MinorSchema,
      invoice_count: CountSchema,
    }),
  ),
});

export const SeriesResultSchema = z.array(SalesJsonSchema.extend({ start: LocalDateSchema }));

export const TopProductsResultSchema = z.object({
  total: MinorSchema,
  items: z.array(
    z.object({
      product_id: z.uuid(),
      variant_id: z.uuid().nullable(),
      label: z.string(),
      unit: z.string(),
      currency: z.string().length(3),
      quantity_scaled: MinorSchema,
      revenue_minor: MinorSchema,
    }),
  ),
});

export const TopCustomersResultSchema = z.object({
  total: MinorSchema,
  items: z.array(
    z.object({
      customer_id: z.uuid(),
      currency: z.string().length(3),
      revenue_minor: MinorSchema,
      invoice_count: CountSchema,
    }),
  ),
});

export const LowStockRowSchema = z.object({
  organization_id: z.uuid(),
  location_id: z.uuid(),
  product_id: z.uuid(),
  variant_id: z.uuid().nullable(),
  on_hand_scaled: MinorSchema,
  reorder_scaled: MinorSchema,
  unit: z.string(),
  alerted_at: InstantSchema,
  adjustment_scaled: MinorSchema,
});

export const CampaignRowSchema = z.object({
  campaign_id: z.uuid(),
  organization_id: z.uuid(),
  name: z.string().nullable(),
  template_key: z.string().nullable(),
  status: z.enum(CAMPAIGN_STATUSES).nullable(),
  status_at: InstantSchema.nullable(),
  starts_at: InstantSchema.nullable(),
  ends_at: InstantSchema.nullable(),
  rewards_granted: CountSchema,
  issued: CountSchema,
  claims_submitted: CountSchema,
  claimed: CountSchema,
  claims_rejected: CountSchema,
  redeemed: CountSchema,
  coupon_redemptions: CountSchema,
  expired: CountSchema,
  revoked: CountSchema,
  reward_cost_minor: MinorSchema,
  currency: z.string().length(3).nullable(),
  by_branch: z.record(
    z.string(),
    z.object({ redeemed: CountSchema, reward_cost_minor: MinorSchema }),
  ),
  attributed_revenue_minor: MinorSchema,
  new_customers: CountSchema,
  returning_customers: CountSchema,
  derived_at: InstantSchema.nullable(),
});
export type CampaignRow = z.output<typeof CampaignRowSchema>;

export const DrawRowSchema = z.object({
  draw_id: z.uuid(),
  organization_id: z.uuid(),
  campaign_id: z.uuid().nullable(),
  status: z.enum(DRAW_STATUSES).nullable(),
  scheduled_at: InstantSchema.nullable(),
  schedule_event_at: InstantSchema.nullable(),
  completed_at: InstantSchema.nullable(),
  live_entries: CountSchema,
  final_entries: CountSchema.nullable(),
  participants: CountSchema,
  winners: CountSchema,
});

export const AgingRowSchema = z.object({
  organization_id: z.uuid(),
  kind: z.enum(AGING_KINDS),
  snapshot_date: LocalDateSchema,
  currency: z.string().length(3),
  total_minor: MinorSchema,
  bucket_0_30_minor: MinorSchema,
  bucket_31_60_minor: MinorSchema,
  bucket_61_90_minor: MinorSchema,
  bucket_90_plus_minor: MinorSchema,
  document_count: CountSchema,
});

export const TaskCountsSchema = z.object({
  orders_to_confirm: CountSchema,
  orders_to_fulfil: CountSchema,
  claims_to_review: CountSchema,
  low_stock_items: CountSchema,
  stock_outs: CountSchema,
});

export const PlatformAnalyticsResultSchema = z.object({
  days: z.array(
    z.object({
      day: LocalDateSchema,
      signups: CountSchema,
      new_orgs: CountSchema,
      active_orgs: CountSchema,
      invoices: CountSchema,
      gmv_minor: MinorSchema,
      campaigns_active: CountSchema,
      campaigns_activated: CountSchema,
      vouchers_issued: CountSchema,
      vouchers_redeemed: CountSchema,
      online_payments_minor: MinorSchema,
      billing_revenue_minor: MinorSchema,
      mrr_minor: MinorSchema,
    }),
  ),
  active_organizations: CountSchema,
  current_mrr_minor: MinorSchema,
  paying_subscriptions: CountSchema,
});

export const SearchHitsSchema = z.array(
  z.object({
    kind: z.enum(SEARCH_KINDS),
    id: z.uuid(),
    title: z.string(),
    subtitle: z.string().nullable(),
    score: z.number(),
  }),
);

export const RefreshResultSchema = z.object({
  day: LocalDateSchema,
  aging_snapshots: CountSchema,
  campaigns_refreshed: CountSchema,
  pruned_stock_deltas: CountSchema,
});

export const PlanPriceResultSchema = z
  .object({
    plan_code: z.string(),
    cycle: z.enum(BILLING_CYCLES),
    amount_minor: MinorSchema,
    currency: z.string().length(3),
  })
  .nullable();

export const LayoutRowSchema = z.object({
  user_id: z.uuid().transform((id) => asId<'UserId'>(id)),
  organization_id: z.uuid().transform((id) => asId<'OrganizationId'>(id)),
  layout: z.array(WidgetPlacementSchema),
  version: CountSchema,
  updated_at: InstantSchema,
});

export const SavedFilterRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  user_id: z.uuid(),
  report_id: z.string(),
  name: z.string(),
  params: z.record(z.string(), z.unknown()),
  created_at: InstantSchema,
});

export const ScheduleRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  report_id: z.string(),
  name: z.string(),
  params: z.record(z.string(), z.unknown()),
  format: z.enum(REPORT_FORMATS),
  cadence: z.enum(REPORT_CADENCES),
  hour: CountSchema,
  minute: CountSchema,
  day_of_week: CountSchema.nullable(),
  day_of_month: CountSchema.nullable(),
  time_zone: z.string(),
  recipients: z.array(z.string()),
  next_run_at: InstantSchema,
  last_run_at: InstantSchema.nullable(),
  last_status: z.enum(RUN_STATUSES).nullable(),
  last_error: z.string().nullable(),
  is_active: z.boolean(),
  version: CountSchema,
  created_by: z.uuid(),
  created_at: InstantSchema,
  updated_at: InstantSchema,
});
export type ScheduleRow = z.output<typeof ScheduleRowSchema>;

export const ExportRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  report_id: z.string(),
  params: z.record(z.string(), z.unknown()),
  format: z.enum(REPORT_FORMATS),
  status: z.enum(EXPORT_STATUSES),
  file_id: z.uuid().nullable(),
  row_count: CountSchema.nullable(),
  error: z.string().nullable(),
  requested_by: z.uuid(),
  created_at: InstantSchema,
  completed_at: InstantSchema.nullable(),
});
export type ExportRow = z.output<typeof ExportRowSchema>;
