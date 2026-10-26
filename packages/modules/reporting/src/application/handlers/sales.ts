import { defineHandler, type EventHandler } from '@pravah/events';
import { all, asId } from '@pravah/kernel';
import { dayOf } from '../../domain/calendar';
import { aggregateInvoiceLines, type InvoiceFactInput } from '../../domain/sales';
import { handlerName, minorIn, organizationOf, settle, type HandlerDeps } from './support';

/** Adds the invoice to daily, product, customer and platform sales (reversed again on void). */
export function onInvoiceIssued(deps: HandlerDeps): EventHandler<'InvoiceIssued'> {
  return defineHandler({
    name: handlerName('InvoiceIssued'),
    event: 'InvoiceIssued',
    async handle(event, context) {
      const p = event.payload;
      const amounts = all([
        minorIn(p.subtotal, p.currency, 'subtotal'),
        minorIn(p.discountTotal, p.currency, 'discountTotal'),
        minorIn(p.taxTotal, p.currency, 'taxTotal'),
        minorIn(p.grandTotal, p.currency, 'grandTotal'),
        ...p.lines.map((line) => minorIn(line.total, p.currency, 'lines.total')),
      ]);
      if (!amounts.ok) return amounts;
      const [subtotal = 0n, discount = 0n, tax = 0n, total = 0n] = amounts.value;
      const fact: InvoiceFactInput = {
        organizationId: organizationOf(p.organizationId),
        invoiceId: p.invoiceId,
        branchId: p.branchId === null ? null : asId<'BranchId'>(p.branchId),
        customerId: p.customerId === null ? null : asId<'CustomerId'>(p.customerId),
        day: dayOf(deps.calendar, p.issuedAt),
        dueDay: p.dueAt === null ? null : dayOf(deps.calendar, p.dueAt),
        currency: p.currency,
        subtotal,
        discount,
        tax,
        total,
        lines: aggregateInvoiceLines(p.lines),
      };
      return settle(await deps.sales.applyInvoiceIssued(event.id, fact), context, event);
    },
  });
}

/** Takes the invoice's contribution back out of every aggregate it was added to. */
export function onInvoiceVoided(deps: HandlerDeps): EventHandler<'InvoiceVoided'> {
  return defineHandler({
    name: handlerName('InvoiceVoided'),
    event: 'InvoiceVoided',
    async handle(event, context) {
      const p = event.payload;
      const outcome = await deps.sales.applyInvoiceVoided(
        event.id,
        organizationOf(p.organizationId),
        p.invoiceId,
      );
      return settle(outcome, context, event);
    },
  });
}

/** A collection, per payment method, on the payment day at the invoice's branch. */
export function onInvoicePaymentRecorded(
  deps: HandlerDeps,
): EventHandler<'InvoicePaymentRecorded'> {
  return defineHandler({
    name: handlerName('InvoicePaymentRecorded'),
    event: 'InvoicePaymentRecorded',
    async handle(event, context) {
      const p = event.payload;
      const outcome = await deps.sales.applySalesAdjustment(event.id, {
        organizationId: organizationOf(p.organizationId),
        kind: 'payment',
        documentType: 'invoice',
        documentId: p.invoiceId,
        day: dayOf(deps.calendar, p.at),
        currency: p.amount.currency,
        amount: BigInt(p.amount.amount),
        taxable: 0n,
        method: p.method,
      });
      return settle(outcome, context, event);
    },
  });
}

/** Reduces net sales on the credit note's day at the invoice's branch. */
export function onCreditNoteIssued(deps: HandlerDeps): EventHandler<'CreditNoteIssued'> {
  return defineHandler({
    name: handlerName('CreditNoteIssued'),
    event: 'CreditNoteIssued',
    async handle(event, context) {
      const p = event.payload;
      const taxable = minorIn(p.subtotal, p.total.currency, 'subtotal');
      if (!taxable.ok) return taxable;
      const outcome = await deps.sales.applySalesAdjustment(event.id, {
        organizationId: organizationOf(p.organizationId),
        kind: 'credit_note',
        documentType: 'invoice',
        documentId: p.invoiceId,
        day: dayOf(deps.calendar, p.issuedAt),
        currency: p.total.currency,
        amount: BigInt(p.total.amount),
        taxable: taxable.value,
        method: null,
      });
      return settle(outcome, context, event);
    },
  });
}
