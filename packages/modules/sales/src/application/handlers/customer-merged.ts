import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok, type AsyncResult } from '@pravah/kernel';
import { type SalesDeps } from '../deps';
import { workerMeta } from '../support';

/**
 * ADR-0075: `customers_merge` repoints the sales tables it knows; this handler folds every sales
 * row of the merged customers (invoices, quotations, orders, credit notes, payments, challans,
 * recurring schedules, pending orders) into the survivor. Idempotent: a second delivery finds
 * nothing left to move.
 */
export function customerMergedHandler(
  deps: Pick<SalesDeps, 'invoices' | 'clock'>,
): EventHandler<'CustomerMerged'> {
  return defineHandler({
    name: 'sales.onCustomerMerged',
    event: 'CustomerMerged',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      if (p.mergedCustomerIds.length === 0) return ok();
      const moved = await deps.invoices.reassignCustomer(
        asId<'OrganizationId'>(p.organizationId),
        asId<'CustomerId'>(p.survivorCustomerId),
        p.mergedCustomerIds.map((id) => asId<'CustomerId'>(id)),
        workerMeta(deps.clock, event.correlationId),
      );
      return moved.ok ? ok() : moved;
    },
  });
}
