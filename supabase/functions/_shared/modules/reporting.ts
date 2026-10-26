import { err } from '@pravah/kernel';
import {
  createSupabaseReporting,
  type ReportDeliveryPort,
  type ReportFileStore,
  type ReportingModule,
} from '@pravah/reporting';
import { FunctionErrors } from '../errors';
import { withLimit } from '../jobs';
import { type ModuleRegistration, type WorkerServices } from './types';

/**
 * Scheduled reports cannot be stored or emailed from the worker yet: no files-backed
 * `ReportFileStore` exists, and notifications has no `report.ready` template (it owns the wording).
 * A due schedule therefore records a failed run with this code and moves to its next slot, instead
 * of pretending to deliver (supabase/functions/README.md, "Wiring status").
 */
const reportFilesUnavailable: ReportFileStore = {
  save: () =>
    Promise.resolve(
      err(FunctionErrors.CapabilityUnavailable({ step: 'store report file', missing: 'files' })),
    ),
};

const reportDeliveryUnavailable: ReportDeliveryPort = {
  deliver: () =>
    Promise.resolve(
      err(
        FunctionErrors.CapabilityUnavailable({
          step: 'email report',
          missing: 'notifications template report.ready',
        }),
      ),
    ),
};

function createWorkerReporting(services: WorkerServices): ReportingModule {
  return createSupabaseReporting({
    supabase: services.supabase,
    files: reportFilesUnavailable,
    delivery: reportDeliveryUnavailable,
    clock: services.platform.clock,
    ids: services.platform.ids,
  }).module;
}

/**
 * Handlers: `reporting.on<Event>` keep the read models current (each additive write is claimed in
 * `reporting_applied_events`). Jobs: `report_refresh` at 00:15 IST, after the local day closed
 * (ageing snapshots, campaign metrics, `mv_kpi_monthly`), and `scheduled_reports` every 15 minutes.
 */
export const reportingRegistration: ModuleRegistration = {
  module: 'reporting',
  handlers: (services) => createWorkerReporting(services).handlers,
  jobs: (services) => [
    {
      name: 'report_refresh',
      module: 'reporting',
      schedule: '45 18 * * *',
      description:
        'Refresh the reporting read models after local midnight: ageing snapshots, campaign metrics, monthly KPIs.',
      run: (_input, ctx) =>
        createWorkerReporting(services).useCases.refreshReadModels.execute({}, ctx),
    },
    {
      name: 'scheduled_reports',
      module: 'reporting',
      schedule: '*/15 * * * *',
      description:
        'Run the report schedules that are due, store each file and email it to its recipients.',
      run: (input, ctx) =>
        createWorkerReporting(services).useCases.runScheduledReports.execute(withLimit(input), ctx),
    },
  ],
};
