import { createSupabaseAccounting, type AccountingModule } from '@pravah/accounting';
import { createWorkerBilling } from './billing-plans';
import { type ModuleRegistration, type WorkerServices } from './types';

/** accounting on the service role; plan features come from billing-plans' entitlements. */
function createWorkerAccounting(services: WorkerServices): AccountingModule {
  return createSupabaseAccounting({
    supabase: services.supabase,
    entitlements: createWorkerBilling(services).entitlements,
    clock: services.platform.clock,
    ids: services.platform.ids,
  }).module;
}

/**
 * Handlers: `accounting.on<Event>` post the ledger from sales, payments, inventory, purchasing,
 * rewards and engagement events (never plan-gated, ADR-0080), reverse voided invoices and create the
 * chart for a new organization. Job: recurring journals daily at 06:00 IST, when the UTC date the use
 * case runs for is already the Indian date. `depreciation_run` is not scheduled: `RunDepreciation`
 * works per organization and accounting has no cross-organization sweep yet (README).
 */
export const accountingRegistration: ModuleRegistration = {
  module: 'accounting',
  handlers: (services) => createWorkerAccounting(services).handlers,
  jobs: (services) => [
    {
      name: 'recurring_journals',
      module: 'accounting',
      schedule: '30 0 * * *',
      description:
        'Post every recurring journal due today, catching up missed runs; a run never posts twice.',
      run: (_input, ctx) =>
        createWorkerAccounting(services).useCases.runRecurringJournals.execute({}, ctx),
    },
  ],
};
