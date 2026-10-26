import { CryptoIdGenerator, systemClock, type Clock, type IdGenerator } from '@pravah/kernel';
import { type ReportingDeps } from '../application/deps';
import {
  createReportingModule,
  type ReportingModule,
  type ReportingModuleOptions,
} from '../application/module';
import { DEFAULT_CALENDAR, type ReportingCalendar } from '../domain/calendar';
import { type InsightThresholds } from '../domain/insights';
import {
  type CashPositionSource,
  type ReportDeliveryPort,
  type ReportFileStore,
  type ReportRenderer,
} from '../domain/ports';
import {
  InMemoryCashPosition,
  InMemoryCostProjectionStore,
  InMemoryDashboardReadModel,
  InMemoryGrowthProjectionStore,
  InMemoryMaintenance,
  InMemoryPlatformProjectionStore,
  InMemoryPlatformReadModel,
  InMemoryReportExportRepository,
  InMemoryReportFileStore,
  InMemoryReportingDatabase,
  InMemoryReportScheduleRepository,
  InMemorySalesProjectionStore,
  InMemorySavedFilterRepository,
  InMemorySearchIndex,
  InMemoryWidgetLayoutRepository,
  MockReportDelivery,
  StaticPlanPricing,
} from './in-memory';
import { RuleBasedInsights } from './insights/rule-based-insights';
import { CsvReportRenderer } from './renderers/csv-renderer';
import { MockPdfReportRenderer, MockXlsxReportRenderer } from './renderers/mock-renderers';
import {
  SupabaseCostProjectionStore,
  SupabaseDashboardReadModel,
  SupabaseGrowthProjectionStore,
  SupabaseMaintenance,
  SupabasePlanPricing,
  SupabasePlatformProjectionStore,
  SupabasePlatformReadModel,
  SupabaseReportExportRepository,
  SupabaseReportScheduleRepository,
  SupabaseSalesProjectionStore,
  SupabaseSavedFilterRepository,
  SupabaseSearchIndex,
  SupabaseWidgetLayoutRepository,
  asClientLike,
  type ReportingSupabaseClient,
} from './supabase';

export interface InMemoryReportingOptions extends ReportingModuleOptions {
  readonly clock?: Clock | undefined;
  readonly ids?: IdGenerator | undefined;
  readonly calendar?: ReportingCalendar | undefined;
  readonly thresholds?: InsightThresholds | undefined;
  /** Defaults to CSV plus the XLSX and PDF mocks, so every format works in tests and demos. */
  readonly renderers?: readonly ReportRenderer[] | undefined;
  /** `null` to see how the dashboard behaves without accounting wired in. */
  readonly cashPosition?: CashPositionSource | null | undefined;
}

export interface InMemoryReporting {
  readonly db: InMemoryReportingDatabase;
  readonly deps: ReportingDeps;
  readonly module: ReportingModule;
  readonly search: InMemorySearchIndex;
  readonly files: InMemoryReportFileStore;
  readonly delivery: MockReportDelivery;
  readonly cash: InMemoryCashPosition;
  readonly pricing: StaticPlanPricing;
}

/** Everything wired to in-memory adapters: tests, demos and other modules' tests. */
export function createInMemoryReporting(options: InMemoryReportingOptions = {}): InMemoryReporting {
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new CryptoIdGenerator();
  const calendar = options.calendar ?? DEFAULT_CALENDAR;
  const db = new InMemoryReportingDatabase();
  const dashboard = new InMemoryDashboardReadModel(db, calendar);
  const search = new InMemorySearchIndex();
  const files = new InMemoryReportFileStore(ids);
  const delivery = new MockReportDelivery();
  const cash = new InMemoryCashPosition();
  const pricing = new StaticPlanPricing();
  const deps: ReportingDeps = {
    sales: new InMemorySalesProjectionStore(db),
    costs: new InMemoryCostProjectionStore(db),
    growth: new InMemoryGrowthProjectionStore(db),
    platform: new InMemoryPlatformProjectionStore(db),
    maintenance: new InMemoryMaintenance(db, clock),
    dashboard,
    platformAnalytics: new InMemoryPlatformReadModel(db),
    search,
    layouts: new InMemoryWidgetLayoutRepository(db, clock),
    filters: new InMemorySavedFilterRepository(db),
    schedules: new InMemoryReportScheduleRepository(db),
    exports: new InMemoryReportExportRepository(db),
    files,
    delivery,
    renderers: options.renderers ?? [
      new CsvReportRenderer(),
      new MockXlsxReportRenderer(),
      new MockPdfReportRenderer(),
    ],
    cashPosition: options.cashPosition === undefined ? cash : options.cashPosition,
    planPricing: pricing,
    insights: new RuleBasedInsights(dashboard, calendar, options.thresholds),
    calendar,
    ids,
    clock,
  };
  return {
    db,
    deps,
    module: createReportingModule(deps, { reports: options.reports }),
    search,
    files,
    delivery,
    cash,
    pricing,
  };
}

export interface SupabaseReportingOptions extends ReportingModuleOptions {
  /** The request-scoped client for apps (RLS applies) or the service-role client for workers. */
  readonly supabase: ReportingSupabaseClient;
  /** Where exports and scheduled files go (the files module's private bucket). */
  readonly files: ReportFileStore;
  /** Email delivery of scheduled reports (notifications). */
  readonly delivery: ReportDeliveryPort;
  /** Accounting's ledger balances; `null` until wired, and the KPI card then says so. */
  readonly cashPosition?: CashPositionSource | null | undefined;
  /** CSV by default; the web app adds its PDF renderer, XLSX arrives with its writer. */
  readonly renderers?: readonly ReportRenderer[] | undefined;
  readonly clock?: Clock | undefined;
  readonly ids?: IdGenerator | undefined;
  readonly calendar?: ReportingCalendar | undefined;
  readonly thresholds?: InsightThresholds | undefined;
}

/** Dependencies backed by Supabase: every projection write and aggregate read is a SQL function. */
export function createSupabaseReportingDeps(options: SupabaseReportingOptions): ReportingDeps {
  const client = asClientLike(options.supabase);
  const calendar = options.calendar ?? DEFAULT_CALENDAR;
  const dashboard = new SupabaseDashboardReadModel(client, calendar);
  return {
    sales: new SupabaseSalesProjectionStore(client),
    costs: new SupabaseCostProjectionStore(client),
    growth: new SupabaseGrowthProjectionStore(client),
    platform: new SupabasePlatformProjectionStore(client),
    maintenance: new SupabaseMaintenance(client),
    dashboard,
    platformAnalytics: new SupabasePlatformReadModel(client),
    search: new SupabaseSearchIndex(client),
    layouts: new SupabaseWidgetLayoutRepository(client),
    filters: new SupabaseSavedFilterRepository(client),
    schedules: new SupabaseReportScheduleRepository(client),
    exports: new SupabaseReportExportRepository(client),
    files: options.files,
    delivery: options.delivery,
    renderers: options.renderers ?? [new CsvReportRenderer()],
    cashPosition: options.cashPosition ?? null,
    planPricing: new SupabasePlanPricing(client),
    insights: new RuleBasedInsights(dashboard, calendar, options.thresholds),
    calendar,
    ids: options.ids ?? new CryptoIdGenerator(),
    clock: options.clock ?? systemClock,
  };
}

/** Supabase adapters plus the module, for app composition roots and the event worker. */
export function createSupabaseReporting(options: SupabaseReportingOptions): {
  readonly deps: ReportingDeps;
  readonly module: ReportingModule;
} {
  const deps = createSupabaseReportingDeps(options);
  return { deps, module: createReportingModule(deps, { reports: options.reports }) };
}
