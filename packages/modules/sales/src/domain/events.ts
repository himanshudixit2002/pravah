import { type EventName, type EventPayload } from '@pravah/events';
import { Money, type Quantity } from '@pravah/kernel';
import { type CashSessionProps } from './cash-session';
import { type CreditNoteProps } from './credit-note';
import { type InvoiceProps } from './invoice';
import { type PaymentMethod, type PaymentRecordProps } from './payment-record';
import { type BreakupRow } from './tax-computation';

/**
 * An event an adapter publishes with the write that produced it (ADR-0051). The payload builders
 * below are the TypeScript twin of the SQL functions' `jsonb_build_object` calls: in-memory
 * adapters use them, and pgTAP checks the SQL side builds the same keys.
 */
export interface PendingEvent<N extends EventName = EventName> {
  readonly name: N;
  readonly payload: EventPayload<N>;
}

export function pendingEvent<N extends EventName>(name: N, payload: EventPayload<N>): PendingEvent<N> {
  return { name, payload };
}

const money = (m: Money) => m.toJSON();
const iso = (d: Date) => d.toISOString();
const quantity = (q: Quantity) => ({ scaled: q.scaled.toString(), unit: q.unit });

function breakupJson(rows: readonly BreakupRow[], zeroTax = false) {
  return rows.map((b) => ({
    taxType: b.taxType,
    rateBasisPoints: b.rateBasisPoints.toString(),
    taxableAmount: money(b.taxable),
    taxAmount: money(zeroTax ? b.tax.subtract(b.tax) : b.tax),
  }));
}

function required<T>(value: T | null, field: string): T {
  if (value === null) throw new Error(`invoice ${field} is required for this event`);
  return value;
}

export function invoiceIssuedEvent(p: InvoiceProps): PendingEvent<'InvoiceIssued'> {
  return pendingEvent('InvoiceIssued', {
    organizationId: p.organizationId,
    branchId: p.branchId,
    invoiceId: p.id,
    invoiceNumber: required(p.number, 'number'),
    customerId: p.customerId,
    issuedAt: iso(required(p.issuedAt, 'issuedAt')),
    dueAt: p.dueAt === null ? null : iso(p.dueAt),
    placeOfSupplyStateCode: p.placeOfSupplyStateCode,
    reverseCharge: p.reverseCharge,
    currency: p.currency,
    subtotal: money(p.totals.subtotal),
    discountTotal: money(p.totals.discountTotal),
    taxTotal: money(p.totals.taxTotal),
    roundOff: money(p.totals.roundOff),
    grandTotal: money(p.totals.grandTotal),
    taxBreakup: breakupJson(p.totals.breakup),
    lines: p.lines.map((l) => ({
      lineId: l.id,
      productId: l.productId,
      variantId: l.variantId,
      categoryId: l.categoryId,
      description: l.description,
      hsnSac: l.hsnSac,
      quantity: quantity(l.quantity),
      unitPrice: money(l.unitPrice),
      discount: money(l.discountAmount),
      taxableAmount: money(l.taxable),
      taxAmount: money(l.tax),
      total: money(l.total),
    })),
    fingerprint: required(p.fingerprint, 'fingerprint'),
  });
}

/**
 * `remaining` is the grand total less payments only: credit notes and write-offs travel as their
 * own facts, and customers derives "paid" as total minus remaining.
 */
export function paymentRecordedEvent(
  invoice: InvoiceProps,
  payment: PaymentRecordProps,
): PendingEvent<'InvoicePaymentRecorded'> {
  return pendingEvent('InvoicePaymentRecorded', {
    organizationId: invoice.organizationId,
    invoiceId: invoice.id,
    paymentId: payment.id,
    customerId: invoice.customerId,
    amount: money(payment.amount),
    method: payment.method,
    bankAccountId: payment.bankAccountId,
    remaining: money(invoice.totals.grandTotal.subtract(invoice.paid)),
    at: iso(payment.receivedAt),
  });
}

export function invoicePaidEvent(
  invoice: InvoiceProps,
  methods: readonly PaymentMethod[],
  paidAt: Date,
): PendingEvent<'InvoicePaid'> {
  return pendingEvent('InvoicePaid', {
    organizationId: invoice.organizationId,
    invoiceId: invoice.id,
    customerId: invoice.customerId,
    paidAt: iso(paidAt),
    totalPaid: money(invoice.paid),
    methods: [...new Set(methods)].sort(),
  });
}

export function invoiceOverdueEvent(invoice: InvoiceProps, outstanding: Money): PendingEvent<'InvoiceOverdue'> {
  return pendingEvent('InvoiceOverdue', {
    organizationId: invoice.organizationId,
    invoiceId: invoice.id,
    customerId: invoice.customerId,
    dueAt: iso(required(invoice.dueAt, 'dueAt')),
    outstanding: money(outstanding),
  });
}

export function invoiceVoidedEvent(invoice: InvoiceProps): PendingEvent<'InvoiceVoided'> {
  return pendingEvent('InvoiceVoided', {
    organizationId: invoice.organizationId,
    invoiceId: invoice.id,
    customerId: invoice.customerId,
    reason: invoice.voidReason ?? '',
    voidedAt: iso(required(invoice.voidedAt, 'voidedAt')),
    grandTotal: money(invoice.totals.grandTotal),
  });
}

export function invoiceWrittenOffEvent(
  invoice: InvoiceProps,
  amount: Money,
  reason: string,
  at: Date,
): PendingEvent<'InvoiceWrittenOff'> {
  return pendingEvent('InvoiceWrittenOff', {
    organizationId: invoice.organizationId,
    invoiceId: invoice.id,
    customerId: invoice.customerId,
    amount: money(amount),
    reason,
    writtenOffAt: iso(at),
  });
}

/**
 * Under reverse charge the supplier collected no tax, so the credit carries none either: the
 * breakup keeps its taxable values with zero tax and `total` equals `subtotal`, which keeps
 * accounting's Dr Sales / Dr GST / Cr AR entry balanced.
 */
export function creditNoteIssuedEvent(cn: CreditNoteProps): PendingEvent<'CreditNoteIssued'> {
  return pendingEvent('CreditNoteIssued', {
    organizationId: cn.organizationId,
    creditNoteId: cn.id,
    creditNoteNumber: required(cn.number, 'credit note number'),
    invoiceId: cn.invoiceId,
    customerId: cn.customerId,
    reason: cn.reason,
    subtotal: money(cn.subtotal),
    taxTotal: money(cn.reverseCharge ? Money.zero(cn.currency) : cn.taxTotal),
    total: money(cn.total),
    taxBreakup: breakupJson(cn.breakup, cn.reverseCharge),
    issuedAt: iso(required(cn.issuedAt, 'credit note issuedAt')),
  });
}

export function cashSessionClosedEvent(session: CashSessionProps): PendingEvent<'CashSessionClosed'> {
  const rows = (m: ReadonlyMap<PaymentMethod, Money> | null) =>
    [...(m ?? new Map<PaymentMethod, Money>()).entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([method, amount]) => ({ method, amount: money(amount) }));
  return pendingEvent('CashSessionClosed', {
    organizationId: session.organizationId,
    branchId: session.branchId,
    cashSessionId: session.id,
    openedAt: iso(session.openedAt),
    closedAt: iso(required(session.closedAt, 'closedAt')),
    openingFloat: money(session.openingFloat),
    expected: rows(session.expected),
    counted: rows(session.counted),
    variance: money(required(session.varianceTotal, 'varianceTotal')),
  });
}
