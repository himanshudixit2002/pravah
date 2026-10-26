import { unwrapOrThrow } from '@pravah/kernel';
import { type AnyEventHandler } from '@pravah/events';
import { DeleteReportFilterUseCase } from './delete-report-filter';
import { DeleteReportScheduleUseCase } from './delete-report-schedule';
import { type ReportingDeps } from './deps';
import { ExportReportUseCase } from './export-report';
import { reportingHandlers } from './handlers';
import { AskInsightsQuery } from './queries/ask-insights';
import { DashboardSearchQuery } from './queries/dashboard-search';
import { GetActiveCampaignsSummaryQuery } from './queries/get-active-campaigns-summary';
import { GetCampaignAnalyticsQuery } from './queries/get-campaign-analytics';
import { GetDashboardKpisQuery } from './queries/get-dashboard-kpis';
import { GetInsightsQuery } from './queries/get-insights';
import { GetLowStockQuery } from './queries/get-low-stock';
import { GetPlatformAnalyticsQuery } from './queries/get-platform-analytics';
import { GetReportExportQuery } from './queries/get-report-export';
import { GetSalesTrendQuery } from './queries/get-sales-trend';
import { GetTasksAndAlertsQuery } from './queries/get-tasks-and-alerts';
import { GetTopCustomersQuery } from './queries/get-top-customers';
import { GetTopProductsQuery } from './queries/get-top-products';
import { GetUpcomingDrawsQuery } from './queries/get-upcoming-draws';
import { GetWidgetLayoutQuery } from './queries/get-widget-layout';
import { ListReportExportsQuery } from './queries/list-report-exports';
import { ListReportSchedulesQuery } from './queries/list-report-schedules';
import { ListReportsQuery } from './queries/list-reports';
import { ListSavedFiltersQuery } from './queries/list-saved-filters';
import { RefreshReadModelsUseCase } from './refresh-read-models';
import { ReportRegistry, type ReportDefinition } from './report-registry';
import { builtInReports } from './reports';
import { ResetWidgetLayoutUseCase } from './reset-widget-layout';
import { RunReportUseCase } from './run-report';
import { RunScheduledReportsUseCase } from './run-scheduled-reports';
import { SaveReportFilterUseCase } from './save-report-filter';
import { SaveWidgetLayoutUseCase } from './save-widget-layout';
import { ScheduleReportUseCase } from './schedule-report';
import { SetReportScheduleActiveUseCase } from './set-report-schedule-active';
import { SnapshotAgingUseCase } from './snapshot-aging';

/** Every use case, query and handler of the context, wired to one set of dependencies. */
export interface ReportingModule {
  readonly useCases: {
    readonly runReport: RunReportUseCase;
    readonly saveReportFilter: SaveReportFilterUseCase;
    readonly deleteReportFilter: DeleteReportFilterUseCase;
    readonly scheduleReport: ScheduleReportUseCase;
    readonly setReportScheduleActive: SetReportScheduleActiveUseCase;
    readonly deleteReportSchedule: DeleteReportScheduleUseCase;
    readonly runScheduledReports: RunScheduledReportsUseCase;
    readonly exportReport: ExportReportUseCase;
    readonly saveWidgetLayout: SaveWidgetLayoutUseCase;
    readonly resetWidgetLayout: ResetWidgetLayoutUseCase;
    readonly refreshReadModels: RefreshReadModelsUseCase;
    readonly snapshotAging: SnapshotAgingUseCase;
  };
  readonly queries: {
    readonly getDashboardKpis: GetDashboardKpisQuery;
    readonly getSalesTrend: GetSalesTrendQuery;
    readonly getTopProducts: GetTopProductsQuery;
    readonly getTopCustomers: GetTopCustomersQuery;
    readonly getLowStock: GetLowStockQuery;
    readonly getActiveCampaignsSummary: GetActiveCampaignsSummaryQuery;
    readonly getUpcomingDraws: GetUpcomingDrawsQuery;
    readonly getTasksAndAlerts: GetTasksAndAlertsQuery;
    readonly getCampaignAnalytics: GetCampaignAnalyticsQuery;
    readonly getPlatformAnalytics: GetPlatformAnalyticsQuery;
    readonly dashboardSearch: DashboardSearchQuery;
    readonly getWidgetLayout: GetWidgetLayoutQuery;
    readonly getInsights: GetInsightsQuery;
    readonly askInsights: AskInsightsQuery;
    readonly listReports: ListReportsQuery;
    readonly listSavedFilters: ListSavedFiltersQuery;
    readonly listReportSchedules: ListReportSchedulesQuery;
    readonly listReportExports: ListReportExportsQuery;
    readonly getReportExport: GetReportExportQuery;
  };
  /** Subscribers to register with the event dispatcher (`reporting.on<Event>`). */
  readonly handlers: readonly AnyEventHandler[];
  /**
   * The report center's registry, pre-filled with reporting's own reports. Other modules add theirs
   * at composition time: `module.registry.register(trialBalanceReport)`.
   */
  readonly registry: ReportRegistry;
}

export interface ReportingModuleOptions {
  /** Reports provided by other modules, registered after the built-in ones. */
  readonly reports?: readonly ReportDefinition[] | undefined;
}

export function createReportingModule(
  deps: ReportingDeps,
  options: ReportingModuleOptions = {},
): ReportingModule {
  const registry = new ReportRegistry();
  // Built-in ids are fixed and distinct; a duplicate here is a programming error, not a user one.
  for (const definition of [...builtInReports(deps), ...(options.reports ?? [])]) {
    unwrapOrThrow(registry.register(definition));
  }
  return {
    useCases: {
      runReport: new RunReportUseCase(registry),
      saveReportFilter: new SaveReportFilterUseCase(deps, registry),
      deleteReportFilter: new DeleteReportFilterUseCase(deps),
      scheduleReport: new ScheduleReportUseCase(deps, registry),
      setReportScheduleActive: new SetReportScheduleActiveUseCase(deps),
      deleteReportSchedule: new DeleteReportScheduleUseCase(deps),
      runScheduledReports: new RunScheduledReportsUseCase(deps, registry),
      exportReport: new ExportReportUseCase(deps, registry),
      saveWidgetLayout: new SaveWidgetLayoutUseCase(deps),
      resetWidgetLayout: new ResetWidgetLayoutUseCase(deps),
      refreshReadModels: new RefreshReadModelsUseCase(deps),
      snapshotAging: new SnapshotAgingUseCase(deps),
    },
    queries: {
      getDashboardKpis: new GetDashboardKpisQuery(deps),
      getSalesTrend: new GetSalesTrendQuery(deps),
      getTopProducts: new GetTopProductsQuery(deps),
      getTopCustomers: new GetTopCustomersQuery(deps),
      getLowStock: new GetLowStockQuery(deps),
      getActiveCampaignsSummary: new GetActiveCampaignsSummaryQuery(deps),
      getUpcomingDraws: new GetUpcomingDrawsQuery(deps),
      getTasksAndAlerts: new GetTasksAndAlertsQuery(deps),
      getCampaignAnalytics: new GetCampaignAnalyticsQuery(deps),
      getPlatformAnalytics: new GetPlatformAnalyticsQuery(deps),
      dashboardSearch: new DashboardSearchQuery(deps),
      getWidgetLayout: new GetWidgetLayoutQuery(deps),
      getInsights: new GetInsightsQuery(deps),
      askInsights: new AskInsightsQuery(deps),
      listReports: new ListReportsQuery(registry),
      listSavedFilters: new ListSavedFiltersQuery(deps),
      listReportSchedules: new ListReportSchedulesQuery(deps),
      listReportExports: new ListReportExportsQuery(deps),
      getReportExport: new GetReportExportQuery(deps),
    },
    handlers: reportingHandlers(deps),
    registry,
  };
}
