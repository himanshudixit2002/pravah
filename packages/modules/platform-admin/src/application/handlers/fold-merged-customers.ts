import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok } from '@pravah/kernel';
import { type PlatformAdminDeps } from '../deps';

export const FOLD_MERGED_CUSTOMERS_HANDLER = 'platform-admin.foldMergedCustomers';

/**
 * ADR-0075: a customer merge retires the losers, and every module keeping rows by customer folds
 * them into the survivor itself. `risk_signals.customer_id` is a plain reference, so folding is a
 * repoint (`admin_repoint_merged_customers`, service role). Repointing twice changes nothing, so
 * a redelivered event is harmless.
 */
export function foldMergedCustomersHandler(
  deps: Pick<PlatformAdminDeps, 'riskSignals'>,
): EventHandler<'CustomerMerged'> {
  return defineHandler({
    name: FOLD_MERGED_CUSTOMERS_HANDLER,
    event: 'CustomerMerged',
    async handle(event, context) {
      const merged = event.payload.mergedCustomerIds.filter(
        (id) => id !== event.payload.survivorCustomerId,
      );
      if (merged.length === 0) return ok();
      const moved = await deps.riskSignals.repointCustomers(
        asId<'OrganizationId'>(event.payload.organizationId),
        asId<'CustomerId'>(event.payload.survivorCustomerId),
        merged.map((id) => asId<'CustomerId'>(id)),
      );
      if (!moved.ok) return moved;
      context.logger.info('risk signals repointed after customer merge', {
        organizationId: event.payload.organizationId,
        moved: moved.value,
      });
      return ok();
    },
  });
}
