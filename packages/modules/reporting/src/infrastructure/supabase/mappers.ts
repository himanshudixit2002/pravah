import { asId } from '@pravah/kernel';
import { type z } from 'zod';
import { type AgingSnapshot } from '../../domain/aging';
import { type CampaignState } from '../../domain/campaigns';
import { type CostMeasures } from '../../domain/costs';
import { type DrawState } from '../../domain/draws';
import { emptyMeasures, type SalesMeasures } from '../../domain/measures';
import { type BranchScope } from '../../domain/read-models';
import { ReportExport } from '../../domain/report-export';
import { type SavedFilter } from '../../domain/saved-filter';
import { ReportSchedule } from '../../domain/schedule';
import { type LowStockState } from '../../domain/stock';
import { type DashboardLayout } from '../../domain/widget-layout';
import {
  type AgingRowSchema,
  type CampaignRow,
  type CostsJsonSchema,
  type DrawRowSchema,
  type ExportRow,
  type LayoutRowSchema,
  type LowStockRowSchema,
  type SalesJsonSchema,
  type SavedFilterRowSchema,
  type ScheduleRow,
} from './rows';

/**
 * The `p_branch` argument of the read functions: an explicit branch filter, or null. A member
 * restricted to some branches is scoped by `app.reporting_scope` from their membership, so the
 * adapter never sends the list.
 */
export function branchParam(scope: BranchScope): string | null {
  return scope.kind === 'branches' && !scope.includeUnassigned
    ? (scope.branchIds[0] ?? null)
    : null;
}

export function toMeasures(row: z.output<typeof SalesJsonSchema>): SalesMeasures {
  return {
    ...emptyMeasures(),
    invoiceCount: row.invoice_count,
    subtotal: row.subtotal_minor,
    discount: row.discount_minor,
    tax: row.tax_minor,
    total: row.total_minor,
    creditNotes: row.credit_notes_minor,
    creditNotesTaxable: row.credit_notes_taxable_minor,
    collected: row.collected_minor,
    refunds: row.refunds_minor,
    orderCount: row.order_count,
    orderValue: row.order_value_minor,
  };
}

export function toCosts(row: z.output<typeof CostsJsonSchema>): CostMeasures {
  return {
    expenses: row.expenses_minor,
    expenseTax: row.expense_tax_minor,
    billExpenses: row.bill_expenses_minor,
    purchases: row.purchases_minor,
    cogs: row.cogs_minor,
    promoCost: row.promo_cost_minor,
  };
}

export function toLowStock(row: z.output<typeof LowStockRowSchema>): LowStockState {
  return {
    item: {
      organizationId: asId<'OrganizationId'>(row.organization_id),
      locationId: row.location_id,
      productId: row.product_id,
      variantId: row.variant_id,
    },
    onHandScaled: row.on_hand_scaled,
    reorderScaled: row.reorder_scaled,
    unit: row.unit,
    alertedAt: row.alerted_at,
    adjustmentScaled: row.adjustment_scaled,
  };
}

export function toCampaign(row: CampaignRow): CampaignState {
  return {
    organizationId: asId<'OrganizationId'>(row.organization_id),
    campaignId: row.campaign_id,
    name: row.name,
    templateKey: row.template_key,
    status: row.status,
    statusAt: row.status_at,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    counters: {
      rewardsGranted: row.rewards_granted,
      issued: row.issued,
      claimsSubmitted: row.claims_submitted,
      claimed: row.claimed,
      claimsRejected: row.claims_rejected,
      redeemed: row.redeemed,
      couponRedemptions: row.coupon_redemptions,
      expired: row.expired,
      revoked: row.revoked,
    },
    rewardCost: row.reward_cost_minor,
    currency: row.currency,
    byBranch: Object.fromEntries(
      Object.entries(row.by_branch).map(([k, v]) => [
        k,
        { redeemed: v.redeemed, rewardCost: v.reward_cost_minor },
      ]),
    ),
    derived: {
      attributedRevenue: row.attributed_revenue_minor,
      newCustomers: row.new_customers,
      returningCustomers: row.returning_customers,
    },
    derivedAt: row.derived_at,
  };
}

export function toDraw(row: z.output<typeof DrawRowSchema>): DrawState {
  return {
    organizationId: asId<'OrganizationId'>(row.organization_id),
    drawId: row.draw_id,
    campaignId: row.campaign_id,
    status: row.status,
    scheduledAt: row.scheduled_at,
    scheduleEventAt: row.schedule_event_at,
    completedAt: row.completed_at,
    liveEntries: row.live_entries,
    finalEntries: row.final_entries,
    participants: row.participants,
    winners: row.winners,
  };
}

export function toAging(row: z.output<typeof AgingRowSchema>): AgingSnapshot {
  return {
    organizationId: asId<'OrganizationId'>(row.organization_id),
    kind: row.kind,
    snapshotDate: row.snapshot_date,
    currency: row.currency,
    total: row.total_minor,
    buckets: {
      '0_30': row.bucket_0_30_minor,
      '31_60': row.bucket_31_60_minor,
      '61_90': row.bucket_61_90_minor,
      '90_plus': row.bucket_90_plus_minor,
    },
    documentCount: row.document_count,
  };
}

export function toLayout(row: z.output<typeof LayoutRowSchema>): DashboardLayout {
  return {
    userId: row.user_id,
    organizationId: row.organization_id,
    items: row.layout,
    version: row.version,
    updatedAt: row.updated_at,
  };
}

export function toSavedFilter(row: z.output<typeof SavedFilterRowSchema>): SavedFilter {
  return {
    id: asId<'SavedFilterId'>(row.id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    userId: asId<'UserId'>(row.user_id),
    reportId: row.report_id,
    name: row.name,
    params: row.params,
    createdAt: row.created_at,
  };
}

export function toSchedule(row: ScheduleRow): ReportSchedule {
  return ReportSchedule.rehydrate({
    id: asId<'ReportScheduleId'>(row.id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    reportId: row.report_id,
    name: row.name,
    params: row.params,
    format: row.format,
    timing: {
      cadence: row.cadence,
      hour: row.hour,
      minute: row.minute,
      dayOfWeek: row.day_of_week,
      dayOfMonth: row.day_of_month,
      timeZone: row.time_zone,
    },
    recipients: row.recipients,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at,
    lastStatus: row.last_status,
    lastError: row.last_error,
    isActive: row.is_active,
    createdBy: asId<'UserId'>(row.created_by),
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export function toExport(row: ExportRow): ReportExport {
  return ReportExport.rehydrate({
    id: asId<'ReportExportId'>(row.id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    reportId: row.report_id,
    params: row.params,
    format: row.format,
    status: row.status,
    fileId: row.file_id === null ? null : asId<'FileId'>(row.file_id),
    rowCount: row.row_count,
    error: row.error,
    requestedBy: asId<'UserId'>(row.requested_by),
    createdAt: row.created_at,
    completedAt: row.completed_at,
  });
}
