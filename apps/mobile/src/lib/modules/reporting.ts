import { type Clock, type IdGenerator } from '@pravah/kernel';
import {
  InMemoryReportFileStore,
  MockReportDelivery,
  createSupabaseReporting,
  type GetDashboardKpisQuery,
  type GetLowStockQuery,
  type GetSalesTrendQuery,
  type GetTasksAndAlertsQuery,
} from '@pravah/reporting';
import { type SupabaseClient } from '@supabase/supabase-js';

/**
 * reporting on the device: the read models business mode's Today screen shows (KPI cards with
 * period comparison, the sales trend, tasks and alerts, low stock), under the member's RLS
 * session (`report.view`, branch scope). Read models are maintained by the worker's handlers.
 *
 * Report exports and scheduled email delivery run on the web dashboard and in the worker; this
 * wiring does not expose them, so the module's file-store and delivery ports get the package's
 * in-memory adapters, which nothing on the device reaches.
 */
export interface ReportingWiring {
  readonly getDashboardKpis: GetDashboardKpisQuery;
  readonly getSalesTrend: GetSalesTrendQuery;
  readonly getTasksAndAlerts: GetTasksAndAlertsQuery;
  readonly getLowStock: GetLowStockQuery;
}

export function wireSupabaseReporting(options: {
  readonly client: SupabaseClient;
  readonly clock: Clock;
  readonly ids: IdGenerator;
}): ReportingWiring {
  const { module } = createSupabaseReporting({
    supabase: options.client,
    files: new InMemoryReportFileStore(options.ids),
    delivery: new MockReportDelivery(),
    clock: options.clock,
    ids: options.ids,
  });
  return {
    getDashboardKpis: module.queries.getDashboardKpis,
    getSalesTrend: module.queries.getSalesTrend,
    getTasksAndAlerts: module.queries.getTasksAndAlerts,
    getLowStock: module.queries.getLowStock,
  };
}
