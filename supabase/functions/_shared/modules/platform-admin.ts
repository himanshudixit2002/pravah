import { createSupabaseFiles } from '@pravah/files';
import { createSupabasePlatformAdmin, type PlatformAdminModule } from '@pravah/platform-admin';
import { serviceContext, type JobRun, type JobRunRecorder } from '../jobs';
import { createWorkerBilling } from './billing-plans';
import { type ModuleRegistration, type WorkerServices } from './types';

/** platform-admin on the service role, passed as both clients as its factory asks of workers. */
export function createWorkerPlatformAdmin(services: WorkerServices): PlatformAdminModule {
  return createSupabasePlatformAdmin({
    client: services.supabase,
    serviceClient: services.supabase,
    billing: createWorkerBilling(services),
    files: createSupabaseFiles({
      storageClient: services.supabase,
      dbClient: services.supabase,
      ids: services.platform.ids,
      clock: services.platform.clock,
    }),
    ids: services.platform.ids,
  }).module;
}

/**
 * Handler: `platform-admin.foldMergedCustomers` repoints risk signals of merged customers to the
 * survivor (ADR-0075). The module runs no scheduled job; it records the other jobs' runs (below).
 */
export const platformAdminRegistration: ModuleRegistration = {
  module: 'platform-admin',
  handlers: (services) => createWorkerPlatformAdmin(services).handlers,
};

/**
 * Records every scheduled run in `admin_jobs`, the console's job history, through platform-admin's
 * `RecordJobRun` (one `complete` call after the run), after the log recorder wrote its line. A run
 * that cannot be recorded is logged as a warning and never turns the job itself into a failure.
 */
export class AdminJobsRunRecorder implements JobRunRecorder {
  constructor(
    private readonly servicesFor: (correlationId: string) => WorkerServices,
    private readonly log: JobRunRecorder,
  ) {}

  async record(run: JobRun): Promise<void> {
    await this.log.record(run);
    const services = this.servicesFor(run.correlationId);
    const { clock, logger } = services.platform;
    const recorded = await createWorkerPlatformAdmin(services).useCases.recordJobRun.execute(
      {
        phase: 'complete',
        name: run.job,
        outcome: run.status === 'succeeded' ? 'ok' : 'failed',
        startedAt: run.startedAt.toISOString(),
        error: run.error === null ? null : `${run.error.code}: ${run.error.message}`,
        meta: {
          module: run.module,
          correlationId: run.correlationId,
          durationMs: run.finishedAt.getTime() - run.startedAt.getTime(),
          ...(run.summary === null ? {} : { summary: run.summary }),
        },
      },
      serviceContext(run.correlationId, clock, logger),
    );
    if (!recorded.ok) {
      logger.warn('job run was not recorded in admin_jobs', {
        job: run.job,
        code: recorded.error.code,
        reason: recorded.error.message,
        details: recorded.error.details,
      });
    }
  }
}
