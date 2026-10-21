import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok, type Clock } from '@pravah/kernel';
import { DEFAULT_GRACE_DAYS } from '../../domain/billing-cycle';
import { systemContext } from '../authorization';
import { type MarkPastDueUseCase } from '../mark-past-due';

/** A failed platform-billing payment starts dunning. Subscriptions that cannot be dunned are skipped. */
export function createPaymentFailedHandler(deps: {
  readonly markPastDue: MarkPastDueUseCase;
  readonly clock: Clock;
  readonly graceDays?: number;
}): EventHandler<'PaymentFailed'> {
  return defineHandler({
    name: 'billing-plans.start-dunning',
    event: 'PaymentFailed',
    async handle(event, context) {
      const { payload } = event;
      if (payload.flow !== 'platform_billing') return ok();
      const ctx = systemContext({
        organizationId: asId<'OrganizationId'>(payload.organizationId),
        correlationId: event.correlationId,
        clock: deps.clock,
        logger: context.logger,
      });
      const result = await deps.markPastDue.execute(
        {
          organizationId: payload.organizationId,
          graceDays: deps.graceDays ?? DEFAULT_GRACE_DAYS,
          reason: payload.reason,
        },
        ctx,
      );
      if (result.ok) return ok();
      if (
        result.error.code === 'INVALID_STATE_TRANSITION' ||
        result.error.code === 'BILLING_SUBSCRIPTION_NOT_FOUND'
      ) {
        context.logger.warn('payment failed but the subscription cannot be dunned', {
          organizationId: payload.organizationId,
          code: result.error.code,
        });
        return ok();
      }
      return result;
    },
  });
}
