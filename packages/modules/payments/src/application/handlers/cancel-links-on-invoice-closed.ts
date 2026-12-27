import { defineHandler, type EventHandler } from '@pravah/events';
import {
  asId,
  ok,
  type AsyncResult,
  type Clock,
  type Logger,
  type OrganizationId,
} from '@pravah/kernel';
import { PaymentErrors } from '../../domain/errors';
import { type InvoiceId } from '../../domain/ids';
import { systemContext } from '../access';
import { cancelLink } from '../cancel-payment-link';
import { type PaymentsDeps } from '../deps';

/**
 * Once an invoice is fully paid (by any means) or voided, its open payment links are cancelled at the
 * gateway so the customer cannot pay twice. Links already paid or closed are left alone.
 */
async function cancelOpenLinks(
  deps: PaymentsDeps,
  input: {
    readonly organizationId: OrganizationId;
    readonly invoiceId: InvoiceId;
    readonly correlationId: string;
    readonly clock: Clock;
    readonly logger: Logger;
  },
): AsyncResult<void> {
  const links = await deps.links.listByInvoice(input.organizationId, input.invoiceId);
  if (!links.ok) return links;
  const ctx = systemContext({ ...input });
  for (const link of links.value) {
    if (link.status !== 'created') continue;
    const cancelled = await cancelLink(deps, link, ctx);
    if (!cancelled.ok && cancelled.error.code !== PaymentErrors.LinkNotActive.code)
      return cancelled;
  }
  return ok();
}

export function createCancelLinksOnInvoicePaidHandler(deps: {
  readonly payments: PaymentsDeps;
  readonly clock: Clock;
}): EventHandler<'InvoicePaid'> {
  return defineHandler({
    name: 'payments.cancel-links-on-invoice-paid',
    event: 'InvoicePaid',
    handle: (event, context) =>
      cancelOpenLinks(deps.payments, {
        organizationId: asId(event.payload.organizationId),
        invoiceId: asId(event.payload.invoiceId),
        correlationId: event.correlationId,
        clock: deps.clock,
        logger: context.logger,
      }),
  });
}

export function createCancelLinksOnInvoiceVoidedHandler(deps: {
  readonly payments: PaymentsDeps;
  readonly clock: Clock;
}): EventHandler<'InvoiceVoided'> {
  return defineHandler({
    name: 'payments.cancel-links-on-invoice-voided',
    event: 'InvoiceVoided',
    handle: (event, context) =>
      cancelOpenLinks(deps.payments, {
        organizationId: asId(event.payload.organizationId),
        invoiceId: asId(event.payload.invoiceId),
        correlationId: event.correlationId,
        clock: deps.clock,
        logger: context.logger,
      }),
  });
}
