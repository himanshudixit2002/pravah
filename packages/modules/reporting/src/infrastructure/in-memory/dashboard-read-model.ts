import { asId, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type AgingKind, type AgingSnapshot } from '../../domain/aging';
import { type ReportingCalendar } from '../../domain/calendar';
import { type CampaignState, type CampaignStatus } from '../../domain/campaigns';
import { addCostMeasures, emptyCostMeasures } from '../../domain/costs';
import { type DrawState, isUpcomingDraw } from '../../domain/draws';
import { type KpiTotals } from '../../domain/kpi';
import { eachDay, type LocalDate } from '../../domain/local-date';
import { addMeasures, emptyMeasures, netSales, type SalesMeasures } from '../../domain/measures';
import { isOpenOrder } from '../../domain/orders';
import { rangeContains, type DayRange } from '../../domain/period';
import { type DashboardReadModel } from '../../domain/ports';
import {
  branchScopeIncludes,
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
import { isAwaitingReview } from '../../domain/claims';
import { estimatedOnHand, isLow, isStockOut, type LowStockState } from '../../domain/stock';
import { type DailySalesRow, type InMemoryReportingDatabase } from './database';
import { deriveCampaign } from './maintenance';
import { bucketStarts, bucketOf, compareBig, rank } from './series';

/** Mirrors the read functions (`reporting_kpis`, `reporting_sales_series`, ...) over the maps. */
export class InMemoryDashboardReadModel implements DashboardReadModel {
  constructor(
    private readonly db: InMemoryReportingDatabase,
    private readonly calendar: ReportingCalendar,
  ) {}

  kpiTotals(query: KpiTotalsQuery): AsyncResult<KpiTotalsResult> {
    const rows = this.salesRows(query.organizationId, query.scope);
    const organizationLevel = query.scope.kind === 'organization';
    const totals = (range: DayRange): KpiTotals => ({
      sales: sum(rows.filter((row) => rangeContains(range, row.day))),
      costs: organizationLevel ? this.costs(query.organizationId, range) : null,
      newCustomers: organizationLevel ? this.newCustomers(query.organizationId, range) : null,
    });
    const byDay = new Map<LocalDate, SalesMeasures>();
    for (const row of rows)
      byDay.set(row.day, addMeasures(byDay.get(row.day) ?? emptyMeasures(), row.measures));
    const series = eachDay(query.current.from, query.current.to).map((day) => {
      const m = byDay.get(day) ?? emptyMeasures();
      return { day, netSales: netSales(m), collected: m.collected, invoiceCount: m.invoiceCount };
    });
    return Promise.resolve(
      ok({
        currency: rows[0]?.currency ?? this.calendar.currency,
        current: totals(query.current),
        previous: totals(query.previous),
        series,
      }),
    );
  }

  salesSeries(
    organizationId: OrganizationId,
    scope: BranchScope,
    range: DayRange,
    granularity: SeriesGranularity,
  ): AsyncResult<readonly SalesSeriesPoint[]> {
    const buckets = new Map<LocalDate, SalesMeasures>(
      bucketStarts(range, granularity).map((s) => [s, emptyMeasures()]),
    );
    const add = (start: LocalDate, measures: SalesMeasures) =>
      buckets.set(start, addMeasures(buckets.get(start) ?? emptyMeasures(), measures));
    if (granularity === 'month') {
      const lastMonth = bucketOf(range.to, 'month', range);
      for (const row of this.db.monthly.values()) {
        if (this.inScope(row, organizationId, scope) && buckets.has(row.day) && row.day < lastMonth)
          add(row.day, row.measures);
      }
      for (const row of this.salesRows(organizationId, scope)) {
        if (row.day >= lastMonth && row.day <= range.to) add(lastMonth, row.measures);
      }
    } else {
      for (const row of this.salesRows(organizationId, scope)) {
        if (rangeContains(range, row.day)) add(bucketOf(row.day, granularity, range), row.measures);
      }
    }
    return Promise.resolve(
      ok([...buckets.entries()].map(([start, measures]) => ({ start, measures }))),
    );
  }

  topProducts(
    organizationId: OrganizationId,
    scope: BranchScope,
    range: DayRange,
    limit: number,
  ): AsyncResult<Ranking<ProductRanking>> {
    const groups = new Map<string, ProductRanking & { lastDay: LocalDate }>();
    for (const row of this.db.productSales.values()) {
      if (row.organizationId !== organizationId || !branchScopeIncludes(scope, row.branchId))
        continue;
      if (!rangeContains(range, row.day)) continue;
      const k = `${row.productId}|${row.variantId ?? ''}`;
      const g = groups.get(k);
      // The label shown is the most recent description the product was sold under.
      const latest =
        g === undefined || row.day >= g.lastDay ? { label: row.label, lastDay: row.day } : g;
      groups.set(k, {
        productId: row.productId,
        variantId: row.variantId,
        label: latest.label,
        unit: row.unit,
        currency: row.currency,
        quantityScaled: (g?.quantityScaled ?? 0n) + row.quantityScaled,
        revenue: (g?.revenue ?? 0n) + row.revenue,
        lastDay: latest.lastDay,
      });
    }
    const items = [...groups.values()]
      .filter((g) => g.revenue !== 0n || g.quantityScaled !== 0n)
      .map(({ lastDay: _lastDay, ...item }) => item);
    return Promise.resolve(
      ok(rank(items, (item) => `${item.productId}|${item.variantId ?? ''}`, limit)),
    );
  }

  topCustomers(
    organizationId: OrganizationId,
    scope: BranchScope,
    range: DayRange,
    limit: number,
  ): AsyncResult<Ranking<CustomerRanking>> {
    const groups = new Map<string, CustomerRanking>();
    for (const row of this.db.customerSales.values()) {
      if (row.organizationId !== organizationId || !branchScopeIncludes(scope, row.branchId))
        continue;
      if (!rangeContains(range, row.day)) continue;
      const g = groups.get(row.customerId);
      groups.set(row.customerId, {
        customerId: row.customerId,
        currency: row.currency,
        revenue: (g?.revenue ?? 0n) + row.revenue,
        invoiceCount: (g?.invoiceCount ?? 0) + row.invoiceCount,
      });
    }
    const items = [...groups.values()].filter((g) => g.revenue !== 0n || g.invoiceCount !== 0);
    return Promise.resolve(ok(rank(items, (item) => item.customerId, limit)));
  }

  lowStock(
    organizationId: OrganizationId,
    scope: BranchScope,
    limit: number,
  ): AsyncResult<readonly LowStockState[]> {
    return Promise.resolve(ok(this.lowItems(organizationId, scope).slice(0, limit)));
  }

  campaigns(
    organizationId: OrganizationId,
    statuses: readonly CampaignStatus[],
    limit: number,
  ): AsyncResult<readonly CampaignState[]> {
    const found = [...this.db.campaigns.values()]
      .filter(
        (c) =>
          c.organizationId === organizationId && c.status !== null && statuses.includes(c.status),
      )
      .sort(
        (a, b) =>
          (b.statusAt?.getTime() ?? 0) - (a.statusAt?.getTime() ?? 0) ||
          a.campaignId.localeCompare(b.campaignId),
      );
    return Promise.resolve(ok(found.slice(0, limit)));
  }

  campaignAnalytics(
    organizationId: OrganizationId,
    campaignId: string,
  ): AsyncResult<CampaignState | null> {
    const campaign = this.db.campaigns.get(campaignId);
    if (campaign?.organizationId !== organizationId) return Promise.resolve(ok(null));
    return Promise.resolve(ok(deriveCampaign(this.db, campaign)));
  }

  upcomingDraws(
    organizationId: OrganizationId,
    after: Date,
    limit: number,
  ): AsyncResult<readonly DrawState[]> {
    const draws = [...this.db.draws.values()]
      .filter((d) => d.organizationId === organizationId && isUpcomingDraw(d, after))
      .sort(
        (a, b) =>
          (a.scheduledAt?.getTime() ?? 0) - (b.scheduledAt?.getTime() ?? 0) ||
          a.drawId.localeCompare(b.drawId),
      );
    return Promise.resolve(ok(draws.slice(0, limit)));
  }

  taskCounts(organizationId: OrganizationId, scope: BranchScope): AsyncResult<TaskCounts> {
    const orders = [...this.db.orders.values()].filter(
      (o) =>
        o.organizationId === organizationId &&
        isOpenOrder(o) &&
        branchScopeIncludes(scope, o.placement?.branchId ?? null),
    );
    const low = this.lowItems(organizationId, scope);
    return Promise.resolve(
      ok({
        ordersToConfirm: orders.filter((o) => o.status === 'placed').length,
        ordersToFulfil: orders.filter((o) => o.status === 'confirmed' || o.status === 'packed')
          .length,
        claimsToReview: [...this.db.claims.values()].filter(
          (c) => c.organizationId === organizationId && isAwaitingReview(c),
        ).length,
        lowStockItems: low.length,
        stockOuts: low.filter(isStockOut).length,
      }),
    );
  }

  latestAging(
    organizationId: OrganizationId,
    kind: AgingKind,
    onOrBefore: LocalDate,
    currency: string,
  ): AsyncResult<AgingSnapshot | null> {
    let latest: AgingSnapshot | null = null;
    for (const snapshot of this.db.agingSnapshots.values()) {
      const matches =
        snapshot.organizationId === organizationId &&
        snapshot.kind === kind &&
        snapshot.currency === currency &&
        snapshot.snapshotDate <= onOrBefore;
      if (matches && (latest === null || snapshot.snapshotDate > latest.snapshotDate))
        latest = snapshot;
    }
    return Promise.resolve(ok(latest));
  }

  private inScope(row: DailySalesRow, organizationId: OrganizationId, scope: BranchScope): boolean {
    return row.organizationId === organizationId && branchScopeIncludes(scope, row.branchId);
  }

  private salesRows(organizationId: OrganizationId, scope: BranchScope): DailySalesRow[] {
    return [...this.db.dailySales.values()].filter((row) =>
      this.inScope(row, organizationId, scope),
    );
  }

  private costs(organizationId: OrganizationId, range: DayRange) {
    let total = emptyCostMeasures();
    for (const row of this.db.dailyExpenses.values()) {
      if (row.organizationId === organizationId && rangeContains(range, row.day)) {
        total = addCostMeasures(total, row.measures);
      }
    }
    return total;
  }

  private newCustomers(organizationId: OrganizationId, range: DayRange): number {
    return [...this.db.customers.values()].filter(
      (c) => c.organizationId === organizationId && rangeContains(range, c.createdDay),
    ).length;
  }

  private lowItems(organizationId: OrganizationId, scope: BranchScope): LowStockState[] {
    return [...this.db.lowStock.values()]
      .filter(
        (s) =>
          s.item.organizationId === organizationId &&
          branchScopeIncludes(scope, asId<'BranchId'>(s.item.locationId)) &&
          isLow(s),
      )
      .sort(
        (a, b) =>
          compareBig(estimatedOnHand(a), estimatedOnHand(b)) ||
          a.alertedAt.getTime() - b.alertedAt.getTime() ||
          a.item.productId.localeCompare(b.item.productId),
      );
  }
}

function sum(rows: readonly DailySalesRow[]): SalesMeasures {
  return rows.reduce((acc, row) => addMeasures(acc, row.measures), emptyMeasures());
}
