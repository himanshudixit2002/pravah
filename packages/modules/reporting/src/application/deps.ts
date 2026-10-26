import { type Clock, type IdGenerator } from '@pravah/kernel';
import { type ReportingCalendar } from '../domain/calendar';
import {
  type CashPositionSource,
  type CostProjectionStore,
  type DashboardReadModel,
  type DashboardSearchIndex,
  type GrowthProjectionStore,
  type InsightsPort,
  type PlanPricing,
  type PlatformProjectionStore,
  type PlatformReadModel,
  type ReadModelMaintenance,
  type ReportDeliveryPort,
  type ReportExportRepository,
  type ReportFileStore,
  type ReportRenderer,
  type ReportScheduleRepository,
  type SalesProjectionStore,
  type SavedFilterRepository,
  type WidgetLayoutRepository,
} from '../domain/ports';

/**
 * Everything the use cases, queries and handlers of this context need. Composition roots build it
 * once with the in-memory or the Supabase adapters; each use case declares its subset with `Pick`.
 * Reporting publishes no events: it is a sink for every other context's events.
 */
export interface ReportingDeps {
  readonly sales: SalesProjectionStore;
  readonly costs: CostProjectionStore;
  readonly growth: GrowthProjectionStore;
  readonly platform: PlatformProjectionStore;
  readonly maintenance: ReadModelMaintenance;
  readonly dashboard: DashboardReadModel;
  readonly platformAnalytics: PlatformReadModel;
  readonly search: DashboardSearchIndex;
  readonly layouts: WidgetLayoutRepository;
  readonly filters: SavedFilterRepository;
  readonly schedules: ReportScheduleRepository;
  readonly exports: ReportExportRepository;
  readonly files: ReportFileStore;
  readonly delivery: ReportDeliveryPort;
  /** Export formats; CSV is always present, XLSX and PDF plug in here. */
  readonly renderers: readonly ReportRenderer[];
  /** `null` until the app wires accounting's balances; the cash KPI then says so. */
  readonly cashPosition: CashPositionSource | null;
  readonly planPricing: PlanPricing;
  readonly insights: InsightsPort;
  readonly calendar: ReportingCalendar;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}
