import { EventCatalog } from '@pravah/events';
import { Money, asId } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CashSession, expectedTotals, varianceOf } from './cash-session';
import {
  cashSessionClosedEvent,
  invoiceIssuedEvent,
  invoiceOverdueEvent,
  invoicePaidEvent,
  invoiceVoidedEvent,
  invoiceWrittenOffEvent,
  paymentRecordedEvent,
} from './events';
import { lateFeeFor } from './late-fee';
import { PaymentRecord, type PaymentRecordProps } from './payment-record';
import { planTenders } from './pos';
import { reminderFor } from './reminders';
import { FIXTURE_ACTOR, FIXTURE_BRANCH, FIXTURE_NOW, FIXTURE_ORG, anIssuedInvoice, inr } from './testing/fixtures';

const paymentProps = (patch: Partial<PaymentRecordProps> = {}): PaymentRecordProps => ({
  id: asId<'PaymentRecordId'>('99999999-9999-4999-8999-999999999999'),
  organizationId: FIXTURE_ORG,
  invoiceId: asId<'InvoiceId'>('11111111-1111-4111-8111-111111111111'),
  customerId: null,
  branchId: FIXTURE_BRANCH,
  kind: 'payment',
  method: 'cash',
  amount: inr(5_000),
  tendered: null,
  reference: null,
  bankAccountId: null,
  receivedAt: FIXTURE_NOW,
  gatewayPaymentId: null,
  refunds: [],
  allocated: inr(0),
  sourcePaymentId: null,
  cashSessionId: null,
  idempotencyKey: null,
  notes: null,
  createdAt: FIXTURE_NOW,
  createdBy: FIXTURE_ACTOR,
  ...patch,
});

describe('PaymentRecord', () => {
  it('validates kinds and tenders, refunds once per refund id and allocates advances', () => {
    expect(PaymentRecord.create(paymentProps({ amount: inr(0) })).ok).toBe(false);
    expect(PaymentRecord.create(paymentProps({ kind: 'advance' })).ok).toBe(false);
    expect(PaymentRecord.create(paymentProps({ kind: 'advance', invoiceId: null })).ok).toBe(false);
    expect(PaymentRecord.create(paymentProps({ tendered: inr(4_000) })).ok).toBe(false);
    expect(PaymentRecord.create(paymentProps({ method: 'upi', tendered: inr(6_000) })).ok).toBe(false);
    const cash = PaymentRecord.create(paymentProps({ tendered: inr(10_000) }));
    if (!cash.ok) throw new Error('setup');
    expect(cash.value.change()).toEqual(inr(5_000));
    const refund = { refundId: 'r1', amount: inr(2_000), reason: 'partial', at: FIXTURE_NOW };
    expect(cash.value.applyRefund(refund)).toEqual({ ok: true, value: { applied: true } });
    expect(cash.value.applyRefund(refund)).toEqual({ ok: true, value: { applied: false } });
    expect(cash.value.status()).toBe('partially_refunded');
    const over = cash.value.applyRefund({ ...refund, refundId: 'r2', amount: inr(3_001) });
    expect(!over.ok && over.error.code).toBe('SALES_REFUND_EXCEEDS_PAYMENT');
    cash.value.applyRefund({ ...refund, refundId: 'r3', amount: inr(3_000) });
    expect(cash.value.status()).toBe('refunded');
    expect(cash.value.net()).toEqual(inr(0));
    expect(cash.value.allocate(inr(1)).ok).toBe(false);
    const advance = PaymentRecord.create(
      paymentProps({ kind: 'advance', invoiceId: null, customerId: asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000001') }),
    );
    if (!advance.ok) throw new Error('setup');
    expect(advance.value.allocate(inr(3_000)).ok).toBe(true);
    const tooMuch = advance.value.allocate(inr(2_001));
    expect(!tooMuch.ok && tooMuch.error.code).toBe('SALES_ADVANCE_EXCEEDED');
    expect(advance.value.unallocated()).toEqual(inr(2_000));
  });
});

describe('POS tenders', () => {
  it('splits cash, UPI and card, gives change and refuses bad splits', () => {
    const plan = planTenders({
      grandTotal: inr(11_800),
      tenders: [
        { method: 'cash', amount: inr(5_000), tendered: inr(6_000), reference: null },
        { method: 'upi', amount: inr(4_000), tendered: null, reference: 'UTR1' },
        { method: 'card', amount: inr(2_000), tendered: null, reference: null },
      ],
      voucherTotal: inr(800),
      hasCustomer: false,
    });
    expect(plan.ok && plan.value).toMatchObject({ change: inr(1_000), settled: inr(11_800), outstanding: inr(0) });
    const cases = [
      { tenders: [{ method: 'cash' as const, amount: inr(12_000), tendered: null, reference: null }], hasCustomer: true },
      { tenders: [{ method: 'credit' as const, amount: inr(100), tendered: null, reference: null }], hasCustomer: true },
      { tenders: [{ method: 'upi' as const, amount: inr(100), tendered: inr(100), reference: null }], hasCustomer: true },
      { tenders: [{ method: 'cash' as const, amount: inr(100), tendered: inr(50), reference: null }], hasCustomer: true },
      { tenders: [{ method: 'cash' as const, amount: inr(0), tendered: null, reference: null }], hasCustomer: true },
      { tenders: [{ method: 'cash' as const, amount: inr(100), tendered: null, reference: null }], hasCustomer: false },
    ];
    const codes = cases.map((c) => {
      const r = planTenders({ grandTotal: inr(11_800), voucherTotal: inr(0), ...c });
      return r.ok ? 'ok' : r.error.code;
    });
    expect(codes).toEqual([
      'SALES_TENDER_INVALID',
      'SALES_TENDER_INVALID',
      'SALES_TENDER_INVALID',
      'SALES_TENDER_INVALID',
      'SALES_TENDER_INVALID',
      'SALES_CREDIT_REQUIRES_CUSTOMER',
    ]);
    const credit = planTenders({ grandTotal: inr(11_800), tenders: [], voucherTotal: inr(0), hasCustomer: true });
    expect(credit.ok && credit.value.outstanding).toEqual(inr(11_800));
  });
});

describe('CashSession', () => {
  it('expects float + cash taken and reports variance per method', () => {
    const opened = CashSession.open({
      id: asId<'CashSessionId'>('dddddddd-0000-4000-8000-000000000001'),
      organizationId: FIXTURE_ORG,
      branchId: FIXTURE_BRANCH,
      openingFloat: inr(200_000),
      openedBy: FIXTURE_ACTOR,
      now: FIXTURE_NOW,
      notes: null,
    });
    if (!opened.ok) throw new Error('setup');
    const session = opened.value;
    const tenders = [
      { method: 'cash' as const, amount: inr(50_000) },
      { method: 'upi' as const, amount: inr(30_000) },
      { method: 'cash' as const, amount: inr(10_000) },
    ];
    expect(expectedTotals(inr(200_000), tenders).get('cash')).toEqual(inr(260_000));
    const counted = new Map([
      ['cash' as const, inr(259_500)],
      ['upi' as const, inr(30_000)],
    ]);
    expect(session.close({ counted, tenders, closedBy: FIXTURE_ACTOR, now: FIXTURE_NOW, notes: 'Short by ₹5' }).ok).toBe(true);
    const p = session.snapshot();
    expect(p.status).toBe('closed');
    expect(p.variance?.get('cash')).toEqual(inr(-500));
    expect(p.varianceTotal).toEqual(inr(-500));
    const again = session.close({ counted, tenders, closedBy: FIXTURE_ACTOR, now: FIXTURE_NOW, notes: null });
    expect(!again.ok && again.error.code).toBe('SALES_CASH_SESSION_NOT_OPEN');
    const event = cashSessionClosedEvent(p);
    expect(EventCatalog.CashSessionClosed.schema.safeParse(event.payload).success).toBe(true);
    expect(event.payload.variance).toEqual({ amount: '-500', currency: 'INR' });
    expect(varianceOf(new Map(), new Map([['card' as const, inr(5)]]), 'INR').get('card')).toEqual(inr(5));
    expect(CashSession.open({ ...p, openingFloat: inr(-1), now: FIXTURE_NOW, notes: null }).ok).toBe(false);
  });
});

describe('reminders and late fees', () => {
  it('follows the cadence: due soon, overdue checkpoints, final, at most one a day', () => {
    const at = (today: string, sent: { kind: 'due_soon' | 'overdue' | 'final'; sentOn: string }[] = []) =>
      reminderFor({ dueOn: '2026-05-10', today, sent });
    expect(at('2026-05-06')).toBeNull();
    expect(at('2026-05-07')).toBe('due_soon');
    expect(at('2026-05-08', [{ kind: 'due_soon', sentOn: '2026-05-07' }])).toBeNull();
    expect(at('2026-05-10')).toBeNull();
    expect(at('2026-05-11')).toBe('overdue');
    expect(at('2026-05-12', [{ kind: 'overdue', sentOn: '2026-05-11' }])).toBeNull();
    expect(at('2026-05-17', [{ kind: 'overdue', sentOn: '2026-05-11' }])).toBe('overdue');
    expect(at('2026-05-20', [{ kind: 'overdue', sentOn: '2026-05-11' }])).toBe('overdue');
    expect(at('2026-05-20', [{ kind: 'overdue', sentOn: '2026-05-20' }])).toBeNull();
    expect(at('2026-06-09')).toBe('final');
    expect(at('2026-06-20', [{ kind: 'final', sentOn: '2026-06-09' }])).toBeNull();
  });

  it('never sends two reminders on one day (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: -10, max: 60 }), (offset) => {
        const today = new Date(Date.UTC(2026, 4, 10 + offset)).toISOString().slice(0, 10);
        const first = reminderFor({ dueOn: '2026-05-10', today, sent: [] });
        if (first === null) return;
        expect(reminderFor({ dueOn: '2026-05-10', today, sent: [{ kind: first, sentOn: today }] })).toBeNull();
      }),
    );
  });

  it('charges a monthly late fee on the outstanding amount when enabled', () => {
    expect(lateFeeFor({ outstanding: inr(100_000), basisPointsPerMonth: 150, dueOn: '2026-05-10', asOn: '2026-06-01' })).toEqual({
      period: '2026-06',
      daysOverdue: 22,
      amount: inr(1_500),
    });
    expect(lateFeeFor({ outstanding: inr(100_000), basisPointsPerMonth: null, dueOn: '2026-05-10', asOn: '2026-06-01' })).toBeNull();
    expect(lateFeeFor({ outstanding: inr(100_000), basisPointsPerMonth: 150, dueOn: '2026-05-10', asOn: '2026-05-10' })).toBeNull();
    expect(lateFeeFor({ outstanding: inr(10), basisPointsPerMonth: 1, dueOn: '2026-05-10', asOn: '2026-06-01' })).toBeNull();
  });
});

describe('event payloads', () => {
  it('match the catalog schemas', () => {
    const invoice = anIssuedInvoice();
    invoice.applyPayment(inr(11_800), FIXTURE_NOW);
    const p = invoice.snapshot();
    const payment = PaymentRecord.create(paymentProps({ amount: inr(11_800) }));
    if (!payment.ok) throw new Error('setup');
    const events = [
      invoiceIssuedEvent(p),
      paymentRecordedEvent(p, payment.value.snapshot()),
      invoicePaidEvent(p, ['upi', 'cash', 'cash'], FIXTURE_NOW),
      invoiceOverdueEvent(p, inr(100)),
      invoiceWrittenOffEvent(p, inr(100), 'Bad debt', FIXTURE_NOW),
    ];
    for (const e of events) {
      const parsed = EventCatalog[e.name].schema.safeParse(e.payload);
      expect(parsed.success ? e.name : `${e.name}: ${JSON.stringify(parsed.error.issues)}`).toBe(e.name);
    }
    expect(events[2]?.payload).toMatchObject({ methods: ['cash', 'upi'], totalPaid: { amount: '11800' } });
    expect(events[1]?.payload).toMatchObject({ remaining: { amount: '0', currency: 'INR' } });
    const voided = anIssuedInvoice();
    voided.void('Duplicate bill', FIXTURE_NOW);
    expect(EventCatalog.InvoiceVoided.schema.safeParse(invoiceVoidedEvent(voided.snapshot()).payload).success).toBe(true);
    expect(() => invoiceIssuedEvent({ ...p, number: null })).toThrow(/number/);
    expect(Money.zero('INR').isZero()).toBe(true);
  });
});
