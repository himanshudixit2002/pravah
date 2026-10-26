import { createAuditModule, type AuditModule } from '@pravah/audit';
import { type ModuleRegistration, type WorkerServices } from './types';

function createWorkerAudit(services: WorkerServices): AuditModule {
  return createAuditModule({ supabase: services.supabase, clock: services.platform.clock });
}

/**
 * Handlers: `audit.on<Event>` for the catalog's sensitive events (the service role may set the actor
 * and event id). Job: the retention purge, platform-wide and service-role only, nightly at 02:00 IST.
 * The purge takes its retention from the module's floors, so a manual `limit` does not apply.
 */
export const auditRegistration: ModuleRegistration = {
  module: 'audit',
  handlers: (services) => createWorkerAudit(services).handlers,
  jobs: (services) => [
    {
      name: 'audit_retention',
      module: 'audit',
      schedule: '30 20 * * *',
      description:
        'Delete audit entries past retention: three years, seven for financial and reward actions.',
      run: (_input, ctx) => createWorkerAudit(services).purgeExpiredAuditEntries.execute({}, ctx),
    },
  ],
};
