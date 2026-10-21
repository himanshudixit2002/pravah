import {
  CreditNoteIssued,
  InvoiceIssued,
  InvoicePaid,
  InvoicePaymentRecorded,
  InvoiceVoided,
  type EventEnvelope,
  type EventMeta,
} from '@pravah/events';
import { SequentialIdGenerator, unwrapOrThrow, type CustomerId } from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness, type TestHarness } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { createInMemoryCustomers, type InMemoryCustomers } from '../../infrastructure/factories';

const ORG = WELL_KNOWN.organizationA;
const CUSTOMER = WELL_KNOWN.customer1;
const INVOICE_1 = '10000000-0000-4000-8000-000000000001';
const INVOICE_2 = '10000000-0000-4000-8000-000000000002';
const inr = (minor: number) => ({ amount: String(minor), currency: 'INR' });

let harness: TestHarness;
let module: InMemoryCustomers;
const eventIds = new SequentialIdGenerator('e0000000-0000-4000-8000-');

function meta(): EventMeta {
  return {
    id: eventIds.next(),
    occurredAt: harness.clock.now(),
    organizationId: ORG,
    actorId: null,
  };
}

function issued(
  invoiceId: string,
  total: number,
  customerId: CustomerId | null = CUSTOMER,
): EventEnvelope {
  return InvoiceIssued.create(
    {
      organizationId: ORG,
      branchId: null,
      invoiceId,
      invoiceNumber: 'INV/2026-27/0001',
      customerId,
      issuedAt: harness.clock.now().toISOString(),
      dueAt: null,
      placeOfSupplyStateCode: '27',
      reverseCharge: false,
      currency: 'INR',
      subtotal: inr(total),
      discountTotal: inr(0),
      taxTotal: inr(0),
      roundOff: inr(0),
      grandTotal: inr(total),
      taxBreakup: [],
      lines: [],
      fingerprint: `fp-${invoiceId}`,
    },
    meta(),
  );
}

async function stats() {
  return unwrapOrThrow(await module.fakes.stats.get(ORG, CUSTOMER));
}

beforeEach(() => {
  harness = createTestHarness();
  module = createInMemoryCustomers({
    clock: harness.clock,
    ids: new SequentialIdGenerator(),
    publisher: harness.bus,
  });
  harness.subscribe(module.handlers);
});

describe('sales stats handlers', () => {
  it('issue then void nets to zero', async () => {
    await harness.bus.publish([issued(INVOICE_1, 50_000)]);
    expect(await stats()).toMatchObject({ visitCount: 1 });
    expect((await stats())?.lifetimeSpend.amount).toBe(50_000n);
    expect((await stats())?.outstanding.amount).toBe(50_000n);
    await harness.bus.publish([
      InvoiceVoided.create(
        {
          organizationId: ORG,
          invoiceId: INVOICE_1,
          customerId: CUSTOMER,
          reason: 'mistake',
          voidedAt: harness.clock.now().toISOString(),
          grandTotal: inr(50_000),
        },
        meta(),
      ),
    ]);
    const after = await stats();
    expect(after).toMatchObject({ visitCount: 0, firstPurchaseAt: null, lastPurchaseAt: null });
    expect(after?.lifetimeSpend.amount).toBe(0n);
    expect(after?.outstanding.amount).toBe(0n);
    expect(harness.bus.reports.every((r) => r.allSucceeded)).toBe(true);
  });

  it('tracks payments, full payment and credit notes', async () => {
    await harness.bus.publish([issued(INVOICE_1, 50_000), issued(INVOICE_2, 30_000)]);
    await harness.bus.publish([
      InvoicePaymentRecorded.create(
        {
          organizationId: ORG,
          invoiceId: INVOICE_1,
          paymentId: '30000000-0000-4000-8000-000000000001',
          customerId: CUSTOMER,
          amount: inr(30_000),
          method: 'upi',
          bankAccountId: null,
          remaining: inr(20_000),
          at: harness.clock.now().toISOString(),
        },
        meta(),
      ),
    ]);
    expect((await stats())?.outstanding.amount).toBe(50_000n);
    await harness.bus.publish([
      InvoicePaid.create(
        {
          organizationId: ORG,
          invoiceId: INVOICE_2,
          customerId: CUSTOMER,
          paidAt: harness.clock.now().toISOString(),
          totalPaid: inr(30_000),
          methods: ['cash'],
        },
        meta(),
      ),
    ]);
    expect((await stats())?.outstanding.amount).toBe(20_000n);
    await harness.bus.publish([
      CreditNoteIssued.create(
        {
          organizationId: ORG,
          creditNoteId: '40000000-0000-4000-8000-000000000001',
          creditNoteNumber: 'CN/2026-27/0001',
          invoiceId: INVOICE_1,
          customerId: CUSTOMER,
          reason: 'return',
          subtotal: inr(5_000),
          taxTotal: inr(0),
          total: inr(5_000),
          taxBreakup: [],
          issuedAt: harness.clock.now().toISOString(),
        },
        meta(),
      ),
    ]);
    const after = await stats();
    expect(after?.visitCount).toBe(2);
    expect(after?.lifetimeSpend.amount).toBe(75_000n);
    expect(after?.outstanding.amount).toBe(15_000n);
  });

  it('ignores invoices without a customer and redelivered events', async () => {
    await harness.bus.publish([issued(INVOICE_1, 10_000, null)]);
    expect(await stats()).toBeNull();
    const event = issued(INVOICE_2, 10_000);
    await harness.bus.publish([event, event]);
    expect((await stats())?.visitCount).toBe(1);
    const statuses = harness.bus.reports.flatMap((r) => r.outcomes.map((o) => o.status));
    expect(statuses).toContain('skipped_duplicate');
    expect(module.handlers.map((h) => h.event)).toEqual([
      'InvoiceIssued',
      'InvoicePaymentRecorded',
      'InvoicePaid',
      'InvoiceVoided',
      'CreditNoteIssued',
    ]);
    expect(new Set(module.handlers.map((h) => h.name)).size).toBe(5);
  });
});
