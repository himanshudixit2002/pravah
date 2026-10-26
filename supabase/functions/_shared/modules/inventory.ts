import { createSupabaseInventory, type InventoryModule } from '@pravah/inventory';
import { requireServiceContext } from '../jobs';
import { createWorkerBilling } from './billing-plans';
import { type ModuleRegistration, type WorkerServices } from './types';

/** inventory on the service role; plan features come from billing-plans' entitlements. */
function createWorkerInventory(services: WorkerServices): InventoryModule {
  return createSupabaseInventory({
    client: services.supabase,
    entitlements: createWorkerBilling(services).entitlements,
    ids: services.platform.ids,
    clock: services.platform.clock,
  }).module;
}

/**
 * Handlers: `inventory.on<Event>` receive goods, issue invoiced and delivered stock, stage and
 * reserve order lines, and return voided or credited stock (all idempotent). Job: the low-stock sweep
 * every hour, which opens one `StockLow` per position at or below its reorder level and clears
 * replenished ones (issues and adjustments check their own positions; the sweep catches reorder
 * levels changed in the catalog).
 */
export const inventoryRegistration: ModuleRegistration = {
  module: 'inventory',
  handlers: (services) => createWorkerInventory(services).handlers,
  jobs: (services) => [
    {
      name: 'low_stock_check',
      module: 'inventory',
      schedule: '30 * * * *',
      description:
        'Open a low-stock alert for every position at or below its reorder level and clear replenished ones.',
      run: async (_input, ctx) => {
        const allowed = requireServiceContext(ctx);
        if (!allowed.ok) return allowed;
        return createWorkerInventory(services).useCases.checkLowStock.runScheduled(
          ctx.correlationId,
          ctx.clock,
        );
      },
    },
  ],
};
