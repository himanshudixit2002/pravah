import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok, type Clock } from '@pravah/kernel';
import { systemContext } from '../authorization';
import { type RecordPlatformPaymentUseCase } from '../record-platform-payment';

/** Platform-billing payments settle the invoice and end dunning; business collections are ignored. */
export function createPaymentCapturedHandler(deps: {
  readonly recordPlatformPayment: RecordPlatformPaymentUseCase;
  readonly clock: Clock;
}): EventHandler<'PaymentCaptured'> {
  return defineHandler({
    name: 'billing-plans.record-platform-payment',
    event: 'PaymentCaptured',
    async handle(event, context) {
      const { payload } = event;
      if (payload.flow !== 'platform_billing') return ok();
      if (payload.referenceType !== 'invoice' && payload.referenceType !== 'subscription') {
        context.logger.warn('platform payment with an unexpected reference; ignored', {
          paymentId: payload.paymentId,
          referenceType: payload.referenceType,
        });
        return ok();
      }
      const ctx = systemContext({
        organizationId: asId<'OrganizationId'>(payload.organizationId),
        correlationId: event.correlationId,
        clock: deps.clock,
        logger: context.logger,
      });
      const result = await deps.recordPlatformPayment.execute(
        {
          organizationId: payload.organizationId,
          paymentId: payload.paymentId,
          referenceType: payload.referenceType,
          referenceId: payload.referenceId,
          amount: payload.amount,
          paidAt: payload.capturedAt,
        },
        ctx,
      );
      return result.ok ? ok() : result;
    },
  });
}
