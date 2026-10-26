import { defineHandler, type AnyEventHandler, type EventOf } from '@pravah/events';
import { Money, asId, ok, type AsyncResult } from '@pravah/kernel';
import { type CustomerStatsRepository } from '../../domain/ports';

interface WithCustomer {
  readonly organizationId: string;
  readonly customerId: string | null;
  readonly invoiceId: string;
}

function ids(payload: WithCustomer) {
  return {
    organizationId: asId<'OrganizationId'>(payload.organizationId),
    customerId: asId<'CustomerId'>(payload.customerId ?? ''),
    invoiceId: asId<'InvoiceId'>(payload.invoiceId),
  };
}

async function swallowOk<T>(promise: AsyncResult<T>): AsyncResult<void> {
  const r = await promise;
  return r.ok ? ok() : r;
}

/**
 * Keeps `customer_stats` in step with sales. Each handler is idempotent on its own (balances are keyed
 * by invoice; payments carry `remaining`; credit notes are keyed by id) and tolerates reordering: a
 * retried payment, credit note or void may land before its issue (ADR-0004). The dispatcher's processed
 * store makes redelivery a no-op on top. Invoices without a customer are ignored; a refused fact fails
 * the handler so the worker retries it.
 */
export function createSalesStatsHandlers(
  stats: CustomerStatsRepository,
): readonly AnyEventHandler[] {
  const issued = defineHandler({
    name: 'customers.stats.invoice_issued',
    event: 'InvoiceIssued',
    handle(event: EventOf<'InvoiceIssued'>) {
      const p = event.payload;
      if (p.customerId === null) return Promise.resolve(ok());
      return swallowOk(
        stats.recordInvoiceIssued({
          ...ids(p),
          grandTotal: Money.fromJSON(p.grandTotal),
          issuedAt: new Date(p.issuedAt),
        }),
      );
    },
  });
  const payment = defineHandler({
    name: 'customers.stats.invoice_payment_recorded',
    event: 'InvoicePaymentRecorded',
    handle(event: EventOf<'InvoicePaymentRecorded'>) {
      const p = event.payload;
      if (p.customerId === null) return Promise.resolve(ok());
      return swallowOk(
        stats.recordInvoicePayment({ ...ids(p), remaining: Money.fromJSON(p.remaining) }),
      );
    },
  });
  const paid = defineHandler({
    name: 'customers.stats.invoice_paid',
    event: 'InvoicePaid',
    handle(event: EventOf<'InvoicePaid'>) {
      const p = event.payload;
      if (p.customerId === null) return Promise.resolve(ok());
      return swallowOk(stats.recordInvoicePaid(ids(p)));
    },
  });
  const voided = defineHandler({
    name: 'customers.stats.invoice_voided',
    event: 'InvoiceVoided',
    handle(event: EventOf<'InvoiceVoided'>) {
      const p = event.payload;
      if (p.customerId === null) return Promise.resolve(ok());
      return swallowOk(stats.recordInvoiceVoided(ids(p)));
    },
  });
  const credit = defineHandler({
    name: 'customers.stats.credit_note_issued',
    event: 'CreditNoteIssued',
    handle(event: EventOf<'CreditNoteIssued'>) {
      const p = event.payload;
      if (p.customerId === null) return Promise.resolve(ok());
      return swallowOk(
        stats.recordCreditNote({
          ...ids(p),
          creditNoteId: p.creditNoteId,
          total: Money.fromJSON(p.total),
        }),
      );
    },
  });
  return [issued, payment, paid, voided, credit];
}
