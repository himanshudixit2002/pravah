import { createSupabasePurchasing, type PurchasingModule } from '@pravah/purchasing';
import { withLimit } from '../jobs';
import { createWorkerBilling } from './billing-plans';
import { type ModuleRegistration, type WorkerServices } from './types';

/** purchasing on the service role; plan features come from billing-plans' entitlements. */
function createWorkerPurchasing(services: WorkerServices): PurchasingModule {
  return createSupabasePurchasing({
    client: services.supabase,
    entitlements: createWorkerBilling(services).entitlements,
    ids: services.platform.ids,
  }).module;
}

/**
 * Jobs only (purchasing publishes but consumes no events): recurring expenses at 01:15 IST, each due
 * occurrence recorded once in the organization's local day, and payables reminders at 09:00 IST,
 * raising `VendorBillDue` once per bill and stage (due soon, overdue).
 */
export const purchasingRegistration: ModuleRegistration = {
  module: 'purchasing',
  jobs: (services) => [
    {
      name: 'recurring_expenses',
      module: 'purchasing',
      schedule: '45 19 * * *',
      description:
        'Record every recurring expense occurrence due by the local day, catching up at most 24 per template.',
      run: (input, ctx) =>
        createWorkerPurchasing(services).jobs.runRecurringExpenses.execute(withLimit(input), ctx),
    },
    {
      name: 'payables_reminders',
      module: 'purchasing',
      schedule: '30 3 * * *',
      description:
        'Raise VendorBillDue for vendor bills due within three days or overdue, once per bill and stage.',
      run: (input, ctx) =>
        createWorkerPurchasing(services).jobs.remindPayablesDue.execute(withLimit(input), ctx),
    },
  ],
};
