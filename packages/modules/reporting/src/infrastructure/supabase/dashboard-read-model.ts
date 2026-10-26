import { asId, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type AgingKind, type AgingSnapshot } from '../../domain/aging';
import { type ReportingCalendar } from '../../domain/calendar';
import { type CampaignState, type CampaignStatus } from '../../domain/campaigns';
import { type DrawState } from '../../domain/draws';
import { type LocalDate } from '../../domain/local-date';
import { type DayRange } from '../../domain/period';
import { type DashboardReadModel } from '../../domain/ports';
import {
  type BranchScope,
  type CustomerRanking,
  type KpiTotalsQuery,
  type KpiTotalsResult,
  type ProductRanking,
  type Ranking,
  type SalesSeriesPoint,
  type SeriesGranularity,
  type TaskCounts,
} from '../../domain/read-models';
import { type LowStockState } from '../../domain/stock';
import { RowShapeInvalid, many, one, type SupabaseClientLike } from './client';
import {
  branchParam,
  toAging,
  toCampaign,
  toCosts,
  toDraw,
  toLowStock,
  toMeasures,
} from './mappers';
import {
  AgingRowSchema,
  CampaignRowSchema,
  DrawRowSchema,
  KpisResultSchema,
  LowStockRowSchema,
  SeriesResultSchema,
  TaskCountsSchema,
  TopCustomersResultSchema,
  TopProductsResultSchema,
} from './rows';

export const READ_RPC = {
  kpis: 'reporting_kpis',
  series: 'reporting_sales_series',
  topProducts: 'reporting_top_products',
  topCustomers: 'reporting_top_customers',
  campaignAnalytics: 'reporting_campaign_analytics',
  taskCounts: 'reporting_task_counts',
} as const;

const missing = (fn: string) => RowShapeInvalid({ reason: `${fn} returned nothing` });

/**
 * Aggregations through the read functions (they check report.view and the member's branches);
 * plain lists through the tables under RLS.
 */
export class SupabaseDashboardReadModel implements DashboardReadModel {
  constructor(
    private readonly client: SupabaseClientLike,
    private readonly calendar: ReportingCalendar,
  ) {}

  async kpiTotals(query: KpiTotalsQuery): AsyncResult<KpiTotalsResult> {
    const result = await one(
      this.client.rpc(READ_RPC.kpis, {
        p_org: query.organizationId,
        p_branch: branchParam(query.scope),
        p_from: query.current.from,
        p_to: query.current.to,
        p_prev_from: query.previous.from,
        p_prev_to: query.previous.to,
      }),
      KpisResultSchema,
    );
    if (!result.ok) return result;
    if (result.value === null) return err(missing(READ_RPC.kpis));
    const r = result.value;
    const totals = (range: typeof r.current) => ({
      sales: toMeasures(range),
      costs: range.costs === null ? null : toCosts(range.costs),
      newCustomers: range.new_customers,
    });
    return ok({
      currency: r.currency ?? this.calendar.currency,
      current: totals(r.current),
      previous: totals(r.previous),
      series: r.series.map((p) => ({
        day: p.day,
        netSales: p.net_sales_minor,
        collected: p.collected_minor,
        invoiceCount: p.invoice_count,
      })),
    });
  }

  async salesSeries(
    organizationId: OrganizationId,
    scope: BranchScope,
    range: DayRange,
    granularity: SeriesGranularity,
  ): AsyncResult<readonly SalesSeriesPoint[]> {
    const rows = await one(
      this.client.rpc(READ_RPC.series, {
        p_org: organizationId,
        p_branch: branchParam(scope),
        p_from: range.from,
        p_to: range.to,
        p_granularity: granularity,
      }),
      SeriesResultSchema,
    );
    if (!rows.ok) return rows;
    return ok((rows.value ?? []).map((row) => ({ start: row.start, measures: toMeasures(row) })));
  }

  async topProducts(
    organizationId: OrganizationId,
    scope: BranchScope,
    range: DayRange,
    limit: number,
  ): AsyncResult<Ranking<ProductRanking>> {
    const result = await one(
      this.client.rpc(READ_RPC.topProducts, this.rankingArgs(organizationId, scope, range, limit)),
      TopProductsResultSchema,
    );
    if (!result.ok) return result;
    if (result.value === null) return ok({ items: [], total: 0n });
    return ok({
      total: result.value.total,
      items: result.value.items.map((item) => ({
        productId: item.product_id,
        variantId: item.variant_id,
        label: item.label,
        unit: item.unit,
        currency: item.currency,
        quantityScaled: item.quantity_scaled,
        revenue: item.revenue_minor,
      })),
    });
  }

  async topCustomers(
    organizationId: OrganizationId,
    scope: BranchScope,
    range: DayRange,
    limit: number,
  ): AsyncResult<Ranking<CustomerRanking>> {
    const result = await one(
      this.client.rpc(READ_RPC.topCustomers, this.rankingArgs(organizationId, scope, range, limit)),
      TopCustomersResultSchema,
    );
    if (!result.ok) return result;
    if (result.value === null) return ok({ items: [], total: 0n });
    return ok({
      total: result.value.total,
      items: result.value.items.map((item) => ({
        customerId: asId<'CustomerId'>(item.customer_id),
        currency: item.currency,
        revenue: item.revenue_minor,
        invoiceCount: item.invoice_count,
      })),
    });
  }

  async lowStock(
    organizationId: OrganizationId,
    scope: BranchScope,
    limit: number,
  ): AsyncResult<readonly LowStockState[]> {
    let query = this.client
      .from('rm_low_stock')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('is_low', true);
    const branch = branchParam(scope);
    if (branch !== null) query = query.eq('location_id', branch);
    const rows = await many(
      query
        .order('estimated_scaled', { ascending: true })
        .order('alerted_at', { ascending: true })
        .limit(limit),
      LowStockRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toLowStock)) : rows;
  }

  async campaigns(
    organizationId: OrganizationId,
    statuses: readonly CampaignStatus[],
    limit: number,
  ): AsyncResult<readonly CampaignState[]> {
    const rows = await many(
      this.client
        .from('rm_campaign_funnel')
        .select('*')
        .eq('organization_id', organizationId)
        .in('status', statuses)
        .order('status_at', { ascending: false })
        .order('campaign_id', { ascending: true })
        .limit(limit),
      CampaignRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toCampaign)) : rows;
  }

  async campaignAnalytics(
    organizationId: OrganizationId,
    campaignId: string,
  ): AsyncResult<CampaignState | null> {
    const row = await one(
      this.client.rpc(READ_RPC.campaignAnalytics, { p_campaign: campaignId }),
      CampaignRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value?.organization_id === organizationId ? toCampaign(row.value) : null);
  }

  async upcomingDraws(
    organizationId: OrganizationId,
    after: Date,
    limit: number,
  ): AsyncResult<readonly DrawState[]> {
    const rows = await many(
      this.client
        .from('rm_draws')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('status', 'scheduled')
        .gte('scheduled_at', after.toISOString())
        .order('scheduled_at', { ascending: true })
        .order('draw_id', { ascending: true })
        .limit(limit),
      DrawRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toDraw)) : rows;
  }

  async taskCounts(organizationId: OrganizationId, scope: BranchScope): AsyncResult<TaskCounts> {
    const row = await one(
      this.client.rpc(READ_RPC.taskCounts, { p_org: organizationId, p_branch: branchParam(scope) }),
      TaskCountsSchema,
    );
    if (!row.ok) return row;
    if (row.value === null) return err(missing(READ_RPC.taskCounts));
    const c = row.value;
    return ok({
      ordersToConfirm: c.orders_to_confirm,
      ordersToFulfil: c.orders_to_fulfil,
      claimsToReview: c.claims_to_review,
      lowStockItems: c.low_stock_items,
      stockOuts: c.stock_outs,
    });
  }

  async latestAging(
    organizationId: OrganizationId,
    kind: AgingKind,
    onOrBefore: LocalDate,
    currency: string,
  ): AsyncResult<AgingSnapshot | null> {
    const row = await one(
      this.client
        .from('rm_receivables')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('kind', kind)
        .eq('currency', currency)
        .lte('snapshot_date', onOrBefore)
        .order('snapshot_date', { ascending: false })
        .limit(1)
        .maybeSingle(),
      AgingRowSchema,
    );
    return row.ok ? ok(row.value === null ? null : toAging(row.value)) : row;
  }

  private rankingArgs(
    organizationId: OrganizationId,
    scope: BranchScope,
    range: DayRange,
    limit: number,
  ) {
    return {
      p_org: organizationId,
      p_branch: branchParam(scope),
      p_from: range.from,
      p_to: range.to,
      p_limit: limit,
    };
  }
}
