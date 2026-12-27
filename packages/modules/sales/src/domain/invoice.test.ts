import { Money, Quantity, asId } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  INVOICE_STATUSES,
  INVOICE_TRANSITIONS,
  canMoveInvoice,
  moveInvoice,
  outstandingOf,
  settledStatus,
} from './invoice-status';
import {
  FIXTURE_NOW,
  aDraftInvoice,
  aLine,
  anIssuedInvoice,
  inr,
  priceFixture,
} from './testing/fixtures';

const later = (days: number) => new Date(FIXTURE_NOW.getTime() + days * 86_400_000);

describe('invoice state machine', () => {
  it('allows exactly the documented moves', () => {
    expect(INVOICE_TRANSITIONS.void).toEqual([]);
    expect(canMoveInvoice('draft', 'paid')).toBe(false);
    expect(canMoveInvoice('overdue', 'partially_paid')).toBe(false);
    expect(canMoveInvoice('paid', 'void')).toBe(false);
    expect(canMoveInvoice('issued', 'issued')).toBe(true);
    const moved = moveInvoice('void', 'issued');
    expect(!moved.ok && moved.error.code).toBe('INVALID_STATE_TRANSITION');
    for (const from of INVOICE_STATUSES) {
      for (const to of INVOICE_TRANSITIONS[from]) expect(moveInvoice(from, to).ok).toBe(true);
    }
  });

  it('derives the settled status from the money and the due date', () => {
    const facts = { grandTotal: inr(1000), paid: inr(0), credited: inr(0), writtenOff: inr(0), dueAt: later(5), now: FIXTURE_NOW };
    expect(settledStatus(facts)).toBe('issued');
    expect(settledStatus({ ...facts, paid: inr(400) })).toBe('partially_paid');
    expect(settledStatus({ ...facts, paid: inr(400), now: later(6) })).toBe('overdue');
    expect(settledStatus({ ...facts, paid: inr(600), credited: inr(400) })).toBe('paid');
    expect(outstandingOf({ ...facts, paid: inr(1200) })).toEqual(inr(0));
  });
});

describe('Invoice aggregate', () => {
  it('creates drafts, refuses invalid ones and replaces draft content', () => {
    const draft = aDraftInvoice();
    expect(draft.status).toBe('draft');
    expect(draft.grandTotal).toEqual(inr(11_800));
    const replaced = draft.replaceDraft(
      { ...draft.snapshot(), priced: priceFixture([aLine({ id: 'x', unitPrice: inr(20_000) })]) },
      later(1),
    );
    expect(replaced.ok).toBe(true);
    expect(draft.grandTotal).toEqual(inr(23_600));
    const tampered = draft.replaceDraft({ ...draft.snapshot(), paymentTermsDays: 400, priced: priceFixture([aLine({ id: 'x' })]) }, later(1));
    expect(!tampered.ok && tampered.error.code).toBe('VALIDATION_FAILED');
  });

  it('issues once, sets the due date from the terms, and refuses proformas', () => {
    const invoice = anIssuedInvoice();
    const p = invoice.snapshot();
    expect(p.status).toBe('issued');
    expect(p.dueAt).toEqual(later(30));
    const again = invoice.markIssued({ number: 'X', fiscalYear: '2026-27', issuedAt: FIXTURE_NOW, issueDate: '2026-04-10', fingerprint: 'x' });
    expect(!again.ok && again.error.code).toBe('SALES_INVOICE_NOT_DRAFT');
    const edit = invoice.replaceDraft({ ...p, priced: priceFixture([aLine({ id: 'x' })]) }, later(1));
    expect(!edit.ok && edit.error.code).toBe('SALES_INVOICE_NOT_DRAFT');
    const proforma = aDraftInvoice({ isProforma: true });
    const issued = proforma.markIssued({ number: 'X', fiscalYear: '2026-27', issuedAt: FIXTURE_NOW, issueDate: '2026-04-10', fingerprint: 'x' });
    expect(!issued.ok && issued.error.code).toBe('SALES_PROFORMA_NOT_ISSUABLE');
    expect(proforma.assignProformaNumber('PI/2026-27/0001', '2026-27', FIXTURE_NOW).ok).toBe(true);
    expect(proforma.snapshot().number).toBe('PI/2026-27/0001');
    expect(invoice.assignProformaNumber('PI', '2026-27', FIXTURE_NOW).ok).toBe(false);
  });

  it('takes partial payments to paid and refuses overpayment', () => {
    const invoice = anIssuedInvoice();
    const draft = aDraftInvoice();
    const onDraft = draft.applyPayment(inr(100), FIXTURE_NOW);
    expect(!onDraft.ok && onDraft.error.code).toBe('SALES_INVOICE_NOT_OPEN');
    const zero = invoice.applyPayment(inr(0), FIXTURE_NOW);
    expect(!zero.ok && zero.error.code).toBe('SALES_AMOUNT_INVALID');
    const first = invoice.applyPayment(inr(5_000), FIXTURE_NOW);
    expect(first.ok && first.value).toEqual({ from: 'issued', to: 'partially_paid', becamePaid: false });
    const over = invoice.applyPayment(inr(6_801), FIXTURE_NOW);
    expect(!over.ok && over.error.code).toBe('SALES_PAYMENT_EXCEEDS_OUTSTANDING');
    const rest = invoice.applyPayment(inr(6_800), FIXTURE_NOW);
    expect(rest.ok && rest.value.becamePaid).toBe(true);
    expect(invoice.outstanding()).toEqual(inr(0));
    const more = invoice.applyPayment(inr(1), FIXTURE_NOW);
    expect(!more.ok && more.error.code).toBe('SALES_PAYMENT_EXCEEDS_OUTSTANDING');
  });

  it('moves back on refunds and becomes overdue only past its due date', () => {
    const invoice = anIssuedInvoice();
    expect(invoice.applyPayment(inr(11_800), FIXTURE_NOW).ok).toBe(true);
    const refund = invoice.applyRefund(inr(1_800), later(40));
    expect(refund.ok && refund.value.to).toBe('overdue');
    const tooMuch = invoice.applyRefund(inr(10_001), later(40));
    expect(!tooMuch.ok && tooMuch.error.code).toBe('SALES_REFUND_EXCEEDS_PAYMENT');
    const fresh = anIssuedInvoice();
    expect(fresh.markOverdue(later(29))).toBe(false);
    expect(fresh.markOverdue(later(31))).toBe(true);
    expect(fresh.markOverdue(later(32))).toBe(false);
    expect(fresh.status).toBe('overdue');
    const partial = fresh.applyPayment(inr(800), later(33));
    expect(partial.ok && partial.value.to).toBe('overdue');
    const noTerms = anIssuedInvoice({ paymentTermsDays: null });
    expect(noTerms.markOverdue(later(400))).toBe(false);
  });

  it('caps credits, writes off the balance and keeps refunds due', () => {
    const invoice = anIssuedInvoice();
    expect(invoice.creditCapacity()).toEqual(inr(11_800));
    expect(invoice.applyCredit(inr(1_800), FIXTURE_NOW).ok).toBe(true);
    const over = invoice.applyCredit(inr(10_001), FIXTURE_NOW);
    expect(!over.ok && over.error.code).toBe('SALES_CREDIT_NOTE_EXCEEDS_INVOICE');
    expect(invoice.applyPayment(inr(9_000), FIXTURE_NOW).ok).toBe(true);
    const off = invoice.writeOff(FIXTURE_NOW);
    expect(off.ok && off.value.amount).toEqual(inr(1_000));
    expect(off.ok && off.value.becamePaid).toBe(true);
    const twice = invoice.writeOff(FIXTURE_NOW);
    expect(!twice.ok && twice.error.code).toBe('SALES_INVOICE_NOT_OPEN');
    expect(invoice.refundDue()).toEqual(inr(0));
    const paid = anIssuedInvoice();
    paid.applyPayment(inr(11_800), FIXTURE_NOW);
    paid.applyCredit(inr(1_000), FIXTURE_NOW);
    expect(paid.refundDue()).toEqual(inr(1_000));
  });

  it('voids only invoices with nothing received, keeping the row', () => {
    const draft = aDraftInvoice();
    expect(draft.void('typo', FIXTURE_NOW)).toEqual({ ok: true, value: 'draft' });
    const issued = anIssuedInvoice();
    const short = issued.void('x', FIXTURE_NOW);
    expect(!short.ok && short.error.code).toBe('VALIDATION_FAILED');
    expect(issued.void('Wrong customer', FIXTURE_NOW)).toEqual({ ok: true, value: 'issued' });
    expect(issued.snapshot().voidReason).toBe('Wrong customer');
    const voidAgain = issued.void('Again please', FIXTURE_NOW);
    expect(!voidAgain.ok && voidAgain.error.code).toBe('INVALID_STATE_TRANSITION');
    const paid = anIssuedInvoice();
    paid.applyPayment(inr(100), FIXTURE_NOW);
    const withPayment = paid.void('Customer returned', FIXTURE_NOW);
    expect(!withPayment.ok && withPayment.error.code).toBe('SALES_INVOICE_HAS_PAYMENTS');
    paid.applyRefund(inr(100), FIXTURE_NOW);
    expect(paid.void('Customer returned', FIXTURE_NOW).ok).toBe(true);
    const credited = anIssuedInvoice();
    credited.applyCredit(inr(100), FIXTURE_NOW);
    const withCredit = credited.void('Too late now', FIXTURE_NOW);
    expect(!withCredit.ok && withCredit.error.code).toBe('SALES_INVOICE_HAS_CREDITS');
  });

  it('never lets money exceed the total through any sequence of operations (property)', () => {
    const op = fc.oneof(
      fc.record({ kind: fc.constant('pay' as const), amount: fc.integer({ min: 1, max: 15_000 }) }),
      fc.record({ kind: fc.constant('refund' as const), amount: fc.integer({ min: 1, max: 15_000 }) }),
      fc.record({ kind: fc.constant('credit' as const), amount: fc.integer({ min: 1, max: 15_000 }) }),
    );
    fc.assert(
      fc.property(fc.array(op, { maxLength: 20 }), (ops) => {
        const invoice = anIssuedInvoice({ lines: [aLine({ id: 'a', quantity: Quantity.of(1) })] });
        for (const o of ops) {
          const amount = inr(o.amount);
          if (o.kind === 'pay') invoice.applyPayment(amount, FIXTURE_NOW);
          else if (o.kind === 'refund') invoice.applyRefund(amount, FIXTURE_NOW);
          else invoice.applyCredit(amount, FIXTURE_NOW);
          const p = invoice.snapshot();
          expect(p.paid.isNegative()).toBe(false);
          expect(p.paid.add(p.credited).lessThanOrEqual(p.totals.grandTotal.add(p.credited))).toBe(true);
          expect(p.credited.lessThanOrEqual(p.totals.grandTotal)).toBe(true);
          expect(invoice.outstanding().isNegative()).toBe(false);
          expect(invoice.status === 'paid').toBe(invoice.outstanding().isZero());
        }
      }),
    );
  });

  it('reassigns merged customers and caches the QR signature', () => {
    const invoice = anIssuedInvoice();
    invoice.attachQrSignature('ab'.repeat(32));
    invoice.reassignCustomer(asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000009'), later(1));
    invoice.bumpVersion();
    const p = invoice.snapshot();
    expect(p.qrSignature).toBe('ab'.repeat(32));
    expect(p.customerId).toBe('cccccccc-0000-4000-8000-000000000009');
    expect(p.version).toBe(2);
    expect(Money.zero('INR').equals(invoice.refundDue())).toBe(true);
  });
});
