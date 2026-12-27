import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok, type Clock } from '@pravah/kernel';
import { PaymentErrors } from '../../domain/errors';
import { systemContext } from '../access';
import { type CreateRouteTransferUseCase } from '../create-route-transfer';

/**
 * Route collections are transferred to the organization's linked account once captured. A pending
 * linked account fails the handler, so the worker retries it later; anything that is not a Route
 * collection is skipped.
 */
export function createRouteTransferHandler(deps: {
  readonly createTransfer: CreateRouteTransferUseCase;
  readonly clock: Clock;
}): EventHandler<'PaymentCaptured'> {
  return defineHandler({
    name: 'payments.route-transfer',
    event: 'PaymentCaptured',
    async handle(event, context) {
      const { payload } = event;
      if (payload.flow !== 'business_collection') return ok();
      const ctx = systemContext({
        organizationId: asId<'OrganizationId'>(payload.organizationId),
        correlationId: event.correlationId,
        clock: deps.clock,
        logger: context.logger,
      });
      const result = await deps.createTransfer.execute({ paymentId: payload.paymentId }, ctx);
      if (result.ok || result.error.code === PaymentErrors.TransferNotApplicable.code) return ok();
      return result;
    },
  });
}
