/**
 * @pravah/reporting public API. Other modules import only from this file (contract suites: the
 * test-only `@pravah/reporting/testing` entry).
 *
 * CQRS-lite read models projected from every context's events (daily sales, products, customers,
 * costs, receivables and payables ageing, campaign funnel, draws, low stock, platform analytics),
 * dashboard KPIs with period comparison, the report center (registry, saved filters, scheduled
 * delivery, exports), widget layouts, rule-based insights and dashboard search.
 */
export const MODULE_NAME = 'reporting' as const;

// Domain: values, read-model types, rules and ports
export { ReportingErrors, reportingErrorByCode, type ReportingErrorCode } from './domain/errors';
export {
  type FileId,
  type ReportExportId,
  type ReportScheduleId,
  type SavedFilterId,
} from './domain/ids';
export {
  addDays,
  addMonths,
  compareLocalDates,
  daysBetween,
  eachDay,
  endOfMonth,
  fiscalYearStart,
  isValidTimeZone,
  localDate,
  parseLocalDate,
  startOfMonth,
  startOfQuarter,
  startOfWeek,
  toLocalDate,
  unsafeLocalDate,
  weekdayOf,
  zonedInstant,
  type LocalDate,
} from './domain/local-date';
export { DEFAULT_CALENDAR, dayOf, todayIn, type ReportingCalendar } from './domain/calendar';
export {
  MAX_RANGE_DAYS,
  PERIODS,
  dayRange,
  isPeriod,
  precedingRange,
  rangeContains,
  rangeLength,
  resolvePeriod,
  type DayRange,
  type Period,
  type PeriodRanges,
} from './domain/period';
export {
  deltaBasisPoints,
  directionOf,
  shareBasisPoints,
  type Direction,
} from './domain/comparison';
export {
  KPI_KEYS,
  KPI_UNAVAILABLE_REASONS,
  assembleKpiCards,
  operatingProfit,
  type BalancePair,
  type KpiCard,
  type KpiInputs,
  type KpiKey,
  type KpiSeriesPoint,
  type KpiTotals,
  type KpiUnavailableReason,
  type KpiUnit,
} from './domain/kpi';
export {
  addMeasures,
  emptyMeasures,
  netSales,
  netTaxableSales,
  type DailySalesDelta,
  type DailySalesKey,
  type SalesMeasures,
} from './domain/measures';
export {
  ADJUSTMENT_KINDS,
  DOCUMENT_TYPES,
  adjustmentMeasures,
  aggregateInvoiceLines,
  invoiceContribution,
  invoiceStub,
  isCounted,
  outstandingOf,
  settlesInvoice,
  type AdjustmentKind,
  type CustomerSalesDelta,
  type DocumentType,
  type InvoiceContribution,
  type InvoiceFactInput,
  type InvoiceFactState,
  type InvoiceLineFact,
  type PlatformInvoiceDelta,
  type ProductSalesDelta,
  type SalesAdjustmentInput,
} from './domain/sales';
export {
  OPEN_ORDER_STATUSES,
  ORDER_STATUSES,
  applyOrderChange,
  isOpenOrder,
  orderStatusRank,
  type OrderChange,
  type OrderPlacement,
  type OrderState,
  type OrderStatus,
} from './domain/orders';
export {
  BILL_LINE_KINDS,
  addCostMeasures,
  applyBillChange,
  billCostMeasures,
  billOutstanding,
  emptyCostMeasures,
  expenseDelta,
  operatingExpenses,
  type BillChange,
  type BillFactState,
  type CostMeasures,
  type ExpenseDelta,
} from './domain/costs';
export {
  estimatedOnHand,
  isLow,
  isStockOut,
  stateFromSnapshot,
  stockItemKey,
  type LowStockState,
  type StockChange,
  type StockDelta,
  type StockItemKey,
  type StockSnapshot,
} from './domain/stock';
export {
  CAMPAIGN_STATUSES,
  FUNNEL_COUNTERS,
  NO_BRANCH_KEY,
  applyCampaignChange,
  campaignChange,
  classifyParticipants,
  funnelStages,
  redemptionRateBasisPoints,
  roiBasisPoints,
  type CampaignChange,
  type CampaignState,
  type CampaignStatus,
  type FunnelCounter,
  type FunnelCounters,
} from './domain/campaigns';
export {
  CLAIM_STATUSES,
  applyClaimChange,
  isAwaitingReview,
  type ClaimChange,
  type ClaimState,
  type ClaimStatus,
} from './domain/claims';
export {
  DRAW_STATUSES,
  applyDrawChange,
  drawEntries,
  isUpcomingDraw,
  type DrawChange,
  type DrawState,
  type DrawStatus,
} from './domain/draws';
export {
  PLATFORM_CURRENCY,
  SUBSCRIPTION_STATUSES,
  countsTowardMrr,
  monthlyRecurringRevenue,
  platformDelta,
  subscriptionMrr,
  totalMrr,
  type BillingCycle,
  type PlanPrice,
  type PlatformDelta,
  type SubscriptionChange,
  type SubscriptionStatus,
} from './domain/platform';
export {
  AGING_BUCKETS,
  AGING_KINDS,
  agingBucket,
  computeAging,
  type AgingBucket,
  type AgingKind,
  type AgingSnapshot,
} from './domain/aging';
export {
  DEFAULT_LAYOUT,
  GRID_COLUMNS,
  MAX_WIDGETS,
  WIDGET_CATALOG,
  WIDGET_IDS,
  defaultDashboardLayout,
  isWidgetId,
  validateLayout,
  type DashboardLayout,
  type WidgetId,
  type WidgetPlacement,
} from './domain/widget-layout';
export {
  COLUMN_TYPES,
  cellText,
  reportTable,
  type ColumnType,
  type ReportCell,
  type ReportColumn,
  type ReportRow,
  type ReportTable,
} from './domain/report-table';
export {
  CsvBuilder,
  escapeCsvField,
  neutralizeFormula,
  parseCsv,
  tableToCsv,
  type CsvField,
} from './domain/csv';
export {
  MAX_RECIPIENTS,
  REPORT_CADENCES,
  REPORT_FORMATS,
  ReportSchedule,
  nextRunAt,
  normalizeRecipients,
  validateTiming,
  type ReportCadence,
  type ReportFormat,
  type ReportScheduleProps,
  type ScheduleTiming,
} from './domain/schedule';
export {
  EXPORT_STATUSES,
  ReportExport,
  exportStatusMachine,
  type ExportStatus,
  type ReportExportProps,
} from './domain/report-export';
export { validateFilterName, type SavedFilter } from './domain/saved-filter';
export {
  DEFAULT_INSIGHT_THRESHOLDS,
  INSIGHT_KINDS,
  detectSalesDrop,
  detectStockOuts,
  detectUnusualRefundRate,
  type Insight,
  type InsightKind,
  type InsightThresholds,
} from './domain/insights';
export {
  QUESTION_INTENTS,
  parseQuestion,
  type ParsedQuestion,
  type QuestionIntent,
} from './domain/questions';
export {
  SEARCH_KINDS,
  SEARCH_KIND_PERMISSIONS,
  normalizeSearchQuery,
  rankHits,
  type SearchHit,
  type SearchKind,
} from './domain/search';
export {
  ORGANIZATION_SCOPE,
  SERIES_GRANULARITIES,
  branchScopeIncludes,
  type BranchScope,
  type CustomerRanking,
  type KpiTotalsQuery,
  type KpiTotalsResult,
  type PlatformAnalyticsResult,
  type PlatformDay,
  type ProductRanking,
  type Ranking,
  type SalesSeriesPoint,
  type SeriesGranularity,
  type TaskCounts,
} from './domain/read-models';
export * from './domain/ports';

// Contracts
export * from './contracts';

// Application: module, registry, use cases, queries, handlers
export { type ReportingDeps } from './application/deps';
export {
  createReportingModule,
  type ReportingModule,
  type ReportingModuleOptions,
} from './application/module';
export {
  PERMISSIONS,
  isServiceContext,
  requireReportAccess,
  resolveScope,
} from './application/access';
export {
  ReportRegistry,
  canRun,
  defineReport,
  describeReport,
  type ReportDefinition,
} from './application/report-registry';
export { builtInReports } from './application/reports';
export { reportingHandlers, handlerName, type HandlerDeps } from './application/handlers';
export { RunReportUseCase } from './application/run-report';
export { SaveReportFilterUseCase } from './application/save-report-filter';
export { DeleteReportFilterUseCase } from './application/delete-report-filter';
export { ScheduleReportUseCase } from './application/schedule-report';
export { SetReportScheduleActiveUseCase } from './application/set-report-schedule-active';
export { DeleteReportScheduleUseCase } from './application/delete-report-schedule';
export { RunScheduledReportsUseCase } from './application/run-scheduled-reports';
export { ExportReportUseCase, MAX_EXPORT_ROWS } from './application/export-report';
export { SaveWidgetLayoutUseCase } from './application/save-widget-layout';
export { ResetWidgetLayoutUseCase } from './application/reset-widget-layout';
export { RefreshReadModelsUseCase } from './application/refresh-read-models';
export { SnapshotAgingUseCase } from './application/snapshot-aging';
export { GetDashboardKpisQuery } from './application/queries/get-dashboard-kpis';
export { GetSalesTrendQuery } from './application/queries/get-sales-trend';
export { GetTopProductsQuery } from './application/queries/get-top-products';
export { GetTopCustomersQuery } from './application/queries/get-top-customers';
export { GetLowStockQuery } from './application/queries/get-low-stock';
export { GetActiveCampaignsSummaryQuery } from './application/queries/get-active-campaigns-summary';
export { GetUpcomingDrawsQuery } from './application/queries/get-upcoming-draws';
export { GetTasksAndAlertsQuery } from './application/queries/get-tasks-and-alerts';
export { GetCampaignAnalyticsQuery } from './application/queries/get-campaign-analytics';
export { GetPlatformAnalyticsQuery } from './application/queries/get-platform-analytics';
export { DashboardSearchQuery } from './application/queries/dashboard-search';
export { GetWidgetLayoutQuery } from './application/queries/get-widget-layout';
export { GetInsightsQuery } from './application/queries/get-insights';
export { AskInsightsQuery } from './application/queries/ask-insights';
export { ListReportsQuery } from './application/queries/list-reports';
export { ListSavedFiltersQuery } from './application/queries/list-saved-filters';
export { ListReportSchedulesQuery } from './application/queries/list-report-schedules';
export { ListReportExportsQuery } from './application/queries/list-report-exports';
export { GetReportExportQuery } from './application/queries/get-report-export';

// Infrastructure: adapters, composition helpers, test support (no Vitest here: see /testing)
export * from './infrastructure/in-memory';
export * from './infrastructure/supabase';
export { CsvReportRenderer } from './infrastructure/renderers/csv-renderer';
export {
  MockPdfReportRenderer,
  MockXlsxReportRenderer,
} from './infrastructure/renderers/mock-renderers';
export { RuleBasedInsights } from './infrastructure/insights/rule-based-insights';
export {
  SIMILARITY_THRESHOLD,
  SUBSTRING_SCORE,
  trigramSimilarity,
  trigrams,
} from './infrastructure/trigram';
export {
  createInMemoryReporting,
  createSupabaseReporting,
  createSupabaseReportingDeps,
  type InMemoryReporting,
  type InMemoryReportingOptions,
  type SupabaseReportingOptions,
} from './infrastructure/factories';
export { TestEvents, testUuid } from './infrastructure/testing/events';
export {
  BRANCH_1 as TEST_BRANCH_1,
  BRANCH_2 as TEST_BRANCH_2,
  OTHER_ORG as TEST_OTHER_ORGANIZATION,
  WORLD_ORG as TEST_ORGANIZATION,
  allSucceeded,
  createTestWorld,
  type ContextOptions,
  type TestWorld,
} from './infrastructure/testing/world';
