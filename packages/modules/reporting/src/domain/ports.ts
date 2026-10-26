import { type AsyncResult, type OrganizationId, type UserId } from '@pravah/kernel';
import { type AgingKind, type AgingSnapshot } from './aging';
import { type CampaignChange, type CampaignState, type CampaignStatus } from './campaigns';
import { type ClaimChange } from './claims';
import { type BillChange, type ExpenseDelta } from './costs';
import { type DrawChange, type DrawState } from './draws';
import { type ReportExportId, type ReportScheduleId, type SavedFilterId } from './ids';
import { type LocalDate } from './local-date';
import { type OrderChange } from './orders';
import { type DayRange } from './period';
import { type PlatformDelta, type SubscriptionChange } from './platform';
import {
  type BranchScope,
  type CustomerRanking,
  type KpiTotalsQuery,
  type KpiTotalsResult,
  type PlatformAnalyticsResult,
  type ProductRanking,
  type Ranking,
  type SalesSeriesPoint,
  type SeriesGranularity,
  type TaskCounts,
} from './read-models';
import { type ReportExport } from './report-export';
import { type SavedFilter } from './saved-filter';
import { type InvoiceFactInput, type SalesAdjustmentInput } from './sales';
import { type ReportSchedule } from './schedule';
import { type SearchHit, type SearchKind } from './search';
import { type LowStockState, type StockChange } from './stock';
import { type DashboardLayout, type WidgetPlacement } from './widget-layout';

export * from './gateways';

// -----------------------------------------------------------------------------------------------
// Write side: projections maintained by event handlers (worker, service role)
// -----------------------------------------------------------------------------------------------

/**
 * `duplicate`: the (event id, aggregate) pair was applied before, so nothing changed. Every
 * method is atomic and idempotent per event id, on top of the dispatcher's `processed_events`.
 */
export type ApplyOutcome = 'applied' | 'duplicate';

/** Invoices, sales adjustments and orders (`rm_daily_sales`, product and customer sales). */
export interface SalesProjectionStore {
  applyInvoiceIssued(eventId: string, fact: InvoiceFactInput): AsyncResult<ApplyOutcome>;
  applyInvoiceVoided(
    eventId: string,
    organizationId: OrganizationId,
    invoiceId: string,
  ): AsyncResult<ApplyOutcome>;
  /** Payments, credit notes and refunds, attributed to their document's branch once known. */
  applySalesAdjustment(
    eventId: string,
    adjustment: SalesAdjustmentInput,
  ): AsyncResult<ApplyOutcome>;
  applyOrder(eventId: string, change: OrderChange): AsyncResult<ApplyOutcome>;
}

/** Expenses, vendor bills and stock (`rm_daily_expenses`, bill facts, low stock). */
export interface CostProjectionStore {
  applyExpense(eventId: string, delta: ExpenseDelta): AsyncResult<ApplyOutcome>;
  applyBill(eventId: string, change: BillChange): AsyncResult<ApplyOutcome>;
  applyStock(eventId: string, change: StockChange): AsyncResult<ApplyOutcome>;
}

/** Campaign funnel, claims, draws and customer first-seen dates. */
export interface GrowthProjectionStore {
  applyCampaign(eventId: string, change: CampaignChange): AsyncResult<ApplyOutcome>;
  applyClaim(eventId: string, change: ClaimChange): AsyncResult<ApplyOutcome>;
  applyDraw(eventId: string, change: DrawChange): AsyncResult<ApplyOutcome>;
  /** `createdDay` is the local day of `createdAt`, so counting new customers needs no timezone. */
  applyCustomer(
    eventId: string,
    organizationId: OrganizationId,
    customerId: string,
    createdAt: Date,
    createdDay: LocalDate,
  ): AsyncResult<ApplyOutcome>;
}

/** Platform-wide counters and subscriptions (admin analytics). */
export interface PlatformProjectionStore {
  applyPlatform(eventId: string, delta: PlatformDelta): AsyncResult<ApplyOutcome>;
  /** Also records `today`'s MRR gauge from every organization's latest subscription. */
  applySubscription(
    eventId: string,
    change: SubscriptionChange,
    today: LocalDate,
  ): AsyncResult<ApplyOutcome>;
}

export interface RefreshReport {
  readonly agingSnapshots: number;
  readonly campaignsRefreshed: number;
  readonly prunedStockDeltas: number;
  readonly day: LocalDate;
}

/** Scheduled maintenance (pg_cron → `reporting_refresh`). */
export interface ReadModelMaintenance {
  /** Monthly view, ageing snapshots, campaign derived metrics, platform gauges, pruning. */
  refresh(today: LocalDate): AsyncResult<RefreshReport>;
  /** Receivables and payables ageing for `day`; returns the snapshots written. */
  snapshotAging(day: LocalDate): AsyncResult<number>;
}

// -----------------------------------------------------------------------------------------------
// Read side
// -----------------------------------------------------------------------------------------------

export interface DashboardReadModel {
  kpiTotals(query: KpiTotalsQuery): AsyncResult<KpiTotalsResult>;
  salesSeries(
    organizationId: OrganizationId,
    scope: BranchScope,
    range: DayRange,
    granularity: SeriesGranularity,
  ): AsyncResult<readonly SalesSeriesPoint[]>;
  topProducts(
    organizationId: OrganizationId,
    scope: BranchScope,
    range: DayRange,
    limit: number,
  ): AsyncResult<Ranking<ProductRanking>>;
  topCustomers(
    organizationId: OrganizationId,
    scope: BranchScope,
    range: DayRange,
    limit: number,
  ): AsyncResult<Ranking<CustomerRanking>>;
  /** Items still at or under their reorder level, lowest estimated stock first. */
  lowStock(
    organizationId: OrganizationId,
    scope: BranchScope,
    limit: number,
  ): AsyncResult<readonly LowStockState[]>;
  campaigns(
    organizationId: OrganizationId,
    statuses: readonly CampaignStatus[],
    limit: number,
  ): AsyncResult<readonly CampaignState[]>;
  /** One campaign with its derived metrics computed now (not from the last refresh). */
  campaignAnalytics(
    organizationId: OrganizationId,
    campaignId: string,
  ): AsyncResult<CampaignState | null>;
  upcomingDraws(
    organizationId: OrganizationId,
    after: Date,
    limit: number,
  ): AsyncResult<readonly DrawState[]>;
  taskCounts(organizationId: OrganizationId, scope: BranchScope): AsyncResult<TaskCounts>;
  /** The latest snapshot taken on or before `onOrBefore`. */
  latestAging(
    organizationId: OrganizationId,
    kind: AgingKind,
    onOrBefore: LocalDate,
    currency: string,
  ): AsyncResult<AgingSnapshot | null>;
}

export interface PlatformReadModel {
  analytics(range: DayRange): AsyncResult<PlatformAnalyticsResult>;
}

/** Global search for the dashboard command palette. */
export interface DashboardSearchIndex {
  search(
    organizationId: OrganizationId,
    query: string,
    kinds: readonly SearchKind[],
    limit: number,
  ): AsyncResult<readonly SearchHit[]>;
}

// -----------------------------------------------------------------------------------------------
// Repositories of the report center and the dashboard
// -----------------------------------------------------------------------------------------------

export interface WidgetLayoutRepository {
  find(userId: UserId, organizationId: OrganizationId): AsyncResult<DashboardLayout | null>;
  /** Optimistic concurrency: `expectedVersion` 0 creates; a stale version is `CONFLICT`. */
  save(
    userId: UserId,
    organizationId: OrganizationId,
    items: readonly WidgetPlacement[],
    expectedVersion: number,
  ): AsyncResult<DashboardLayout>;
  /** Back to the default layout. */
  remove(userId: UserId, organizationId: OrganizationId): AsyncResult<void>;
}

export interface SavedFilterRepository {
  list(
    organizationId: OrganizationId,
    userId: UserId,
    reportId: string | null,
  ): AsyncResult<readonly SavedFilter[]>;
  find(organizationId: OrganizationId, id: SavedFilterId): AsyncResult<SavedFilter | null>;
  /** One name per user and report: a duplicate is `CONFLICT`. */
  create(filter: SavedFilter): AsyncResult<SavedFilter>;
  delete(organizationId: OrganizationId, id: SavedFilterId): AsyncResult<void>;
}

export interface ReportScheduleRepository {
  create(schedule: ReportSchedule): AsyncResult<ReportSchedule>;
  find(organizationId: OrganizationId, id: ReportScheduleId): AsyncResult<ReportSchedule | null>;
  list(organizationId: OrganizationId): AsyncResult<readonly ReportSchedule[]>;
  /** Optimistic concurrency on `version`; returns the stored schedule with the bumped version. */
  save(schedule: ReportSchedule): AsyncResult<ReportSchedule>;
  delete(organizationId: OrganizationId, id: ReportScheduleId): AsyncResult<void>;
  /**
   * Worker: leases the due schedules (`next_run_at <= now`) for a few minutes so concurrent
   * workers never run one twice; an expired lease (crashed worker) is claimable again.
   */
  claimDue(now: Date, limit: number): AsyncResult<readonly ReportSchedule[]>;
  /** Worker: stores a run's outcome and next slot, and releases the lease. */
  recordRun(schedule: ReportSchedule): AsyncResult<ReportSchedule>;
}

export interface ReportExportRepository {
  create(job: ReportExport): AsyncResult<ReportExport>;
  find(organizationId: OrganizationId, id: ReportExportId): AsyncResult<ReportExport | null>;
  /** Newest first. */
  list(organizationId: OrganizationId, limit: number): AsyncResult<readonly ReportExport[]>;
  save(job: ReportExport): AsyncResult<ReportExport>;
}
