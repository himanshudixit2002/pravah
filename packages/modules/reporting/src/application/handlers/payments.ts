import { defineHandler, type EventHandler, type EventPayload } from '@pravah/events';
import { ok } from '@pravah/kernel';
import { dayOf } from '../../domain/calendar';
import { PLATFORM_CURRENCY, platformDelta } from '../../domain/platform';
import { type DocumentType } from '../../domain/sales';
import { handlerName, organizationOf, settle, settleAll, type HandlerDeps } from './support';

type ReferenceType = EventPayload<'PaymentCaptured'>['referenceType'];

/** Refunds attach to documents whose branch reporting learns; other references stay unassigned. */
function documentTypeOf(reference: ReferenceType): DocumentType | null {
  return reference === 'invoice' || reference === 'order' ? reference : null;
}

/**
 * Gateway captures feed platform analytics only: business collections against invoices reach
 * daily sales through `InvoicePaymentRecorded` (sales records the capture), so counting the
 * capture again would double the collections.
 */
export function onPaymentCaptured(deps: HandlerDeps): EventHandler<'PaymentCaptured'> {
  return defineHandler({
    name: handlerName('PaymentCaptured'),
    event: 'PaymentCaptured',
    async handle(event, context) {
      const p = event.payload;
      if (p.amount.currency !== PLATFORM_CURRENCY) {
        // TODO(later-multi-currency): platform volume in other currencies.
        context.logger.debug('capture outside the platform currency', { eventId: event.id });
        return ok();
      }
      const amount = BigInt(p.amount.amount);
      const delta = platformDelta(
        dayOf(deps.calendar, p.capturedAt),
        p.flow === 'platform_billing' ? { billingRevenue: amount } : { onlinePayments: amount },
      );
      return settle(await deps.platform.applyPlatform(event.id, delta), context, event);
    },
  });
}

/** Business refunds are daily-sales refunds at the document's branch; both flows net platform volume. */
export function onPaymentRefunded(deps: HandlerDeps): EventHandler<'PaymentRefunded'> {
  return defineHandler({
    name: handlerName('PaymentRefunded'),
    event: 'PaymentRefunded',
    async handle(event, context) {
      const p = event.payload;
      const day = dayOf(deps.calendar, p.refundedAt);
      const amount = BigInt(p.amount.amount);
      const documentType = documentTypeOf(p.referenceType);
      const steps =
        p.flow === 'business_collection'
          ? [
              () =>
                deps.sales.applySalesAdjustment(event.id, {
                  organizationId: organizationOf(p.organizationId),
                  kind: 'refund',
                  documentType,
                  documentId: documentType === null ? null : p.referenceId,
                  day,
                  currency: p.amount.currency,
                  amount,
                  taxable: 0n,
                  method: null,
                }),
            ]
          : [];
      const platform =
        p.amount.currency === PLATFORM_CURRENCY
          ? [
              () =>
                deps.platform.applyPlatform(
                  event.id,
                  platformDelta(
                    day,
                    p.flow === 'platform_billing'
                      ? { billingRevenue: -amount }
                      : { onlinePayments: -amount },
                  ),
                ),
            ]
          : [];
      return settleAll([...steps, ...platform], context, event);
    },
  });
}
