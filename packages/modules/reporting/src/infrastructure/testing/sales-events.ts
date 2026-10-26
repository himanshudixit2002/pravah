import {
  CreditNoteIssued,
  InvoiceIssued,
  InvoicePaymentRecorded,
  InvoiceVoided,
  OrderPlaced,
  OrderStatusChanged,
  PaymentCaptured,
  PaymentRefunded,
  type EventMeta,
} from '@pravah/events';

/**
 * Deterministic UUIDs in one namespace per kind of record (`d1` invoices, `e0` events, ...). The
 * namespace is hex-encoded so any short label gives a valid UUID.
 */
export function testUuid(namespace: string, n: number): string {
  const prefix = Array.from(namespace.slice(0, 4), (c) =>
    c.charCodeAt(0).toString(16).padStart(2, '0'),
  )
    .join('')
    .padEnd(8, '0');
  return `${prefix}-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}

/** A catalog `Money` payload. */
export const money = (amount: bigint | number, currency = 'INR') => ({
  amount: String(amount),
  currency,
});

/** A catalog `Quantity` payload (scaled by 1000). */
export const qty = (scaled: bigint | number, unit = 'pcs') => ({ scaled: String(scaled), unit });

/**
 * Builds valid catalog events for one organization: invoices, payments, credit notes and orders.
 * Every event gets a fresh id; pass `at` to control `occurredAt`, which state-like projections
 * order by.
 */
export class SalesTestEvents {
  protected sequence = 0;

  constructor(readonly organizationId: string) {}

  protected meta(at: string): EventMeta {
    this.sequence += 1;
    return {
      // One id namespace per organization, so two factories never mint the same event id.
      id: testUuid(`e${this.organizationId.slice(0, 3)}`, this.sequence),
      occurredAt: new Date(at),
      organizationId: this.organizationId,
      correlationId: `test-${this.sequence}`,
    };
  }

  invoiceIssued(input: {
    invoiceId: string;
    branchId?: string | null;
    customerId?: string | null;
    issuedAt?: string;
    dueAt?: string | null;
    subtotal?: number;
    tax?: number;
    discount?: number;
    currency?: string;
    lines?: {
      productId: string | null;
      variantId?: string | null;
      quantity: number;
      total: number;
      label?: string;
    }[];
  }) {
    const currency = input.currency ?? 'INR';
    const subtotal = input.subtotal ?? 100_000;
    const tax = input.tax ?? 18_000;
    const discount = input.discount ?? 0;
    const total = subtotal - discount + tax;
    const lines = input.lines ?? [{ productId: testUuid('dd', 1), quantity: 1_000, total }];
    return InvoiceIssued.create(
      {
        organizationId: this.organizationId,
        branchId: input.branchId === undefined ? testUuid('b0', 1) : input.branchId,
        invoiceId: input.invoiceId,
        invoiceNumber: `INV/2026-27/${input.invoiceId.slice(-4)}`,
        customerId: input.customerId === undefined ? testUuid('c0', 1) : input.customerId,
        issuedAt: input.issuedAt ?? '2026-10-20T06:30:00.000Z',
        dueAt: input.dueAt === undefined ? '2026-11-19T06:30:00.000Z' : input.dueAt,
        placeOfSupplyStateCode: '27',
        reverseCharge: false,
        currency,
        subtotal: money(subtotal, currency),
        discountTotal: money(discount, currency),
        taxTotal: money(tax, currency),
        roundOff: money(0, currency),
        grandTotal: money(total, currency),
        taxBreakup: [],
        lines: lines.map((line, i) => ({
          lineId: testUuid('11', i + 1),
          productId: line.productId,
          variantId: line.variantId ?? null,
          categoryId: null,
          description: line.label ?? `Item ${i + 1}`,
          hsnSac: null,
          quantity: qty(line.quantity),
          unitPrice: money(line.total, currency),
          discount: money(0, currency),
          taxableAmount: money(line.total, currency),
          taxAmount: money(0, currency),
          total: money(line.total, currency),
        })),
        fingerprint: `fp-${input.invoiceId}`,
      },
      this.meta(input.issuedAt ?? '2026-10-20T06:30:00.000Z'),
    );
  }

  invoiceVoided(invoiceId: string, total = 118_000, at = '2026-10-21T06:30:00.000Z') {
    return InvoiceVoided.create(
      {
        organizationId: this.organizationId,
        invoiceId,
        customerId: null,
        reason: 'mistake',
        voidedAt: at,
        grandTotal: money(total),
      },
      this.meta(at),
    );
  }

  paymentRecorded(
    invoiceId: string,
    amount: number,
    at = '2026-10-21T06:30:00.000Z',
    method: 'cash' | 'upi' | 'card' = 'upi',
  ) {
    return InvoicePaymentRecorded.create(
      {
        organizationId: this.organizationId,
        invoiceId,
        paymentId: testUuid('p0', this.sequence + 1),
        customerId: null,
        amount: money(amount),
        method,
        bankAccountId: null,
        remaining: money(0),
        at,
      },
      this.meta(at),
    );
  }

  creditNote(invoiceId: string, total: number, subtotal: number, at = '2026-10-22T06:30:00.000Z') {
    return CreditNoteIssued.create(
      {
        organizationId: this.organizationId,
        creditNoteId: testUuid('cn', this.sequence + 1),
        creditNoteNumber: 'CN/1',
        invoiceId,
        customerId: null,
        reason: 'return',
        subtotal: money(subtotal),
        taxTotal: money(total - subtotal),
        total: money(total),
        taxBreakup: [],
        issuedAt: at,
      },
      this.meta(at),
    );
  }

  paymentCaptured(
    amount: number,
    flow: 'platform_billing' | 'business_collection',
    at = '2026-10-21T06:30:00.000Z',
  ) {
    return PaymentCaptured.create(
      {
        organizationId: this.organizationId,
        paymentId: testUuid('p1', this.sequence + 1),
        provider: 'mock',
        providerPaymentId: 'pay_1',
        flow,
        referenceType: flow === 'platform_billing' ? 'subscription' : 'invoice',
        referenceId: testUuid('d1', 1),
        customerId: null,
        amount: money(amount),
        fee: null,
        tax: null,
        method: 'upi',
        capturedAt: at,
      },
      this.meta(at),
    );
  }

  paymentRefunded(input: {
    amount: number;
    flow?: 'platform_billing' | 'business_collection';
    referenceType?: 'invoice' | 'order' | 'subscription' | 'storefront_checkout';
    referenceId?: string;
    at?: string;
  }) {
    const at = input.at ?? '2026-10-23T06:30:00.000Z';
    return PaymentRefunded.create(
      {
        organizationId: this.organizationId,
        paymentId: testUuid('p1', 1),
        refundId: testUuid('r0', this.sequence + 1),
        providerRefundId: null,
        flow: input.flow ?? 'business_collection',
        referenceType: input.referenceType ?? 'invoice',
        referenceId: input.referenceId ?? testUuid('d1', 1),
        customerId: null,
        amount: money(input.amount),
        isPartial: true,
        reason: 'customer request',
        refundedAt: at,
      },
      this.meta(at),
    );
  }

  orderPlaced(
    orderId: string,
    total: number,
    branchId: string | null = testUuid('b0', 1),
    at = '2026-10-20T08:00:00.000Z',
  ) {
    return OrderPlaced.create(
      {
        organizationId: this.organizationId,
        orderId,
        orderNumber: 'ORD-1',
        customerId: testUuid('c0', 1),
        branchId,
        fulfilmentMethod: 'pickup',
        paymentMode: 'pay_at_store',
        total: money(total),
        lines: [],
        placedAt: at,
      },
      this.meta(at),
    );
  }

  orderStatus(
    orderId: string,
    toStatus: 'confirmed' | 'packed' | 'delivered' | 'cancelled',
    at: string,
  ) {
    return OrderStatusChanged.create(
      {
        organizationId: this.organizationId,
        orderId,
        customerId: testUuid('c0', 1),
        fromStatus: null,
        toStatus,
        at,
        note: null,
        trackingNumber: null,
        trackingUrl: null,
        invoiceId: null,
      },
      this.meta(at),
    );
  }
}
