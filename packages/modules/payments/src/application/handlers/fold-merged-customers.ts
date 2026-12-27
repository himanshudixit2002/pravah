import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok } from '@pravah/kernel';
import { type PaymentRepository } from '../../domain/ports';

/**
 * ADR-0075: `customers_merge` repoints only the tables on its own list, which does not include
 * `payments`; payments therefore folds a merge itself, moving the losers' payments to the survivor
 * (idempotent: a redelivered event finds nothing left to move).
 */
export function createFoldMergedCustomersHandler(deps: {
  readonly payments: PaymentRepository;
}): EventHandler<'CustomerMerged'> {
  return defineHandler({
    name: 'payments.fold-merged-customers',
    event: 'CustomerMerged',
    async handle(event, context) {
      const { payload } = event;
      if (payload.mergedCustomerIds.length === 0) return ok();
      const moved = await deps.payments.reassignCustomers({
        organizationId: asId<'OrganizationId'>(payload.organizationId),
        survivor: asId<'CustomerId'>(payload.survivorCustomerId),
        losers: payload.mergedCustomerIds.map((id) => asId<'CustomerId'>(id)),
        actorId: null,
        correlationId: event.correlationId,
      });
      if (!moved.ok) return moved;
      context.logger.info('payments moved to the surviving customer', {
        survivor: payload.survivorCustomerId,
        moved: moved.value,
      });
      return ok();
    },
  });
}
