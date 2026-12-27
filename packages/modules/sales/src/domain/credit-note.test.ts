import { Money, Quantity, asId } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CreditNote, planCreditNote, priorCredits, type CreditNoteLine } from './credit-note';
import { creditNoteIssuedEvent } from './events';
import { type CreditNoteId } from './ids';
import { FIXTURE_ACTOR, FIXTURE_NOW, aDraftInvoice, aLine, anIssuedInvoice, inr, lid } from './testing/fixtures';

const id = asId<'CreditNoteId'>('22222222-2222-4222-8222-222222222222') as CreditNoteId;

function lineIds() {
  let n = 0;
  return () => `33333333-3333-4333-8333-${String(++n).padStart(12, '0')}`;
}

function plan(invoice: ReturnType<typeof anIssuedInvoice>, overrides: Partial<Parameters<typeof planCreditNote>[0]> = {}) {
  return planCreditNote({
    id,
    invoice,
    reason: 'Goods returned',
    returns: [],
    adjustments: [],
    previous: new Map(),
    newLineId: lineIds(),
    now: FIXTURE_NOW,
    actorId: FIXTURE_ACTOR,
    ...overrides,
  });
}

const twoLines = () =>
  anIssuedInvoice({
    lines: [
      aLine({ id: 'a', unitPrice: inr(10_050), quantity: Quantity.of(3), variantId: asId('44444444-4444-4444-8444-444444444444') }),
      aLine({ id: 'b', unitPrice: inr(2_000), taxRateBasisPoints: 500n }),
    ],
  });

describe('planCreditNote', () => {
  it('credits a partial return in proportion to the invoice line, with its own tax split', () => {
    const invoice = twoLines();
    const planned = plan(invoice, { returns: [{ invoiceLineId: lid('a'), quantity: Quantity.of(1), restock: true }] });
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    const [line] = planned.value.lines;
    expect(line?.taxable).toEqual(inr(10_050));
    expect(line?.taxes.map((t) => t.amount.amount)).toEqual([905n, 905n]);
    expect(planned.value.total).toEqual(inr(11_860));
    expect(planned.value.breakup.map((b) => b.taxType)).toEqual(['CGST', 'SGST']);
    const note = CreditNote.rehydrate(planned.value);
    expect(note.restockLines()).toEqual([
      { variantId: '44444444-4444-4444-8444-444444444444', productId: null, quantity: Quantity.of(1) },
    ]);
  });

  it('refuses unknown lines, duplicates, excess quantity and bad adjustments', () => {
    const invoice = twoLines();
    const codes = [
      plan(invoice, { returns: [{ invoiceLineId: 'zzz', quantity: Quantity.of(1), restock: false }] }),
      plan(invoice, { returns: [{ invoiceLineId: lid('a'), quantity: Quantity.of(4), restock: false }] }),
      plan(invoice, { returns: [{ invoiceLineId: lid('a'), quantity: Quantity.of(1, 'kg'), restock: false }] }),
      plan(invoice, {
        returns: [{ invoiceLineId: lid('a'), quantity: Quantity.of(1), restock: false }],
        adjustments: [{ invoiceLineId: lid('a'), taxable: inr(1), description: null }],
      }),
      plan(invoice, { adjustments: [{ invoiceLineId: lid('b'), taxable: inr(2_001), description: null }] }),
      plan(invoice, { adjustments: [{ invoiceLineId: lid('b'), taxable: inr(0), description: null }] }),
      plan(invoice),
      plan(invoice, { reason: 'no', returns: [{ invoiceLineId: lid('b'), quantity: Quantity.of(1), restock: false }] }),
      plan(aDraftInvoice(), { returns: [{ invoiceLineId: lid('l1'), quantity: Quantity.of(1), restock: false }] }),
    ].map((r) => (r.ok ? 'ok' : r.error.code));
    expect(codes).toEqual([
      'SALES_CREDIT_NOTE_LINE_INVALID',
      'SALES_CREDIT_NOTE_LINE_INVALID',
      'SALES_CREDIT_NOTE_LINE_INVALID',
      'SALES_CREDIT_NOTE_LINE_INVALID',
      'SALES_CREDIT_NOTE_LINE_INVALID',
      'SALES_CREDIT_NOTE_LINE_INVALID',
      'SALES_INVOICE_EMPTY',
      'VALIDATION_FAILED',
      'SALES_INVOICE_NOT_OPEN',
    ]);
  });

  it('credits exactly the line when it comes back in pieces (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 99_999 }),
        fc.array(fc.integer({ min: 1, max: 5 }), { minLength: 1, maxLength: 6 }),
        (price, pieces) => {
          const qty = pieces.reduce((a, b) => a + b, 0);
          const invoice = anIssuedInvoice({ lines: [aLine({ id: 'a', unitPrice: inr(price), quantity: Quantity.of(qty) })] });
          const done: CreditNoteLine[] = [];
          for (const piece of pieces) {
            const planned = plan(invoice, {
              returns: [{ invoiceLineId: lid('a'), quantity: Quantity.of(piece), restock: false }],
              previous: priorCredits(done, 'INR'),
            });
            expect(planned.ok).toBe(true);
            if (!planned.ok) return;
            done.push(...planned.value.lines);
            invoice.applyCredit(planned.value.total, FIXTURE_NOW);
          }
          const line = invoice.snapshot().lines[0];
          const returned = done.filter((l) => l.kind === 'return');
          expect(Money.sum(returned.map((l) => l.taxable), 'INR')).toEqual(line?.taxable);
          expect(Money.sum(returned.map((l) => l.tax), 'INR')).toEqual(line?.tax);
          expect(invoice.status).toBe('paid');
          expect(invoice.outstanding()).toEqual(inr(0));
        },
      ),
    );
  });

  it('adds the rounding residue when a rounded-up invoice is fully credited', () => {
    const invoice = anIssuedInvoice({ lines: [aLine({ id: 'a', unitPrice: inr(10_050) })] });
    expect(invoice.snapshot().totals.roundOff).toEqual(inr(40));
    const planned = plan(invoice, { returns: [{ invoiceLineId: lid('a'), quantity: Quantity.of(1), restock: false }] });
    expect(planned.ok && planned.value.lines.map((l) => l.kind)).toEqual(['return', 'rounding']);
    expect(planned.ok && planned.value.total).toEqual(invoice.grandTotal);
  });

  it('lets a rounded-down invoice be credited up to its unrounded total', () => {
    const invoice = anIssuedInvoice({ lines: [aLine({ id: 'a', unitPrice: inr(10_000), taxRateBasisPoints: 1200n, quantity: Quantity.of('1.004') })] });
    const { roundOff, grandTotal } = invoice.snapshot().totals;
    expect(roundOff.isNegative()).toBe(true);
    const planned = plan(invoice, { returns: [{ invoiceLineId: lid('a'), quantity: Quantity.of('1.004'), restock: false }] });
    expect(planned.ok && planned.value.total).toEqual(grandTotal.subtract(roundOff));
    if (!planned.ok) return;
    expect(invoice.applyCredit(planned.value.total, FIXTURE_NOW).ok).toBe(true);
    expect(invoice.status).toBe('paid');
    expect(invoice.refundDue()).toEqual(roundOff.negate());
    expect(invoice.creditCapacity()).toEqual(inr(0));
  });

  it('carries no tax in the event under reverse charge, and full tax otherwise', () => {
    const rc = anIssuedInvoice({ options: { reverseCharge: true } });
    const planned = plan(rc, { adjustments: [{ invoiceLineId: lid('l1'), taxable: inr(1_000), description: 'Late delivery discount' }] });
    if (!planned.ok) throw new Error(planned.error.toString());
    expect(planned.value.total).toEqual(inr(1_000));
    expect(planned.value.lines[0]?.description).toBe('Late delivery discount');
    const note = CreditNote.rehydrate(planned.value);
    note.markIssued('CN/2026-27/0001', '2026-27', FIXTURE_NOW, '2026-04-10');
    const event = creditNoteIssuedEvent(note.snapshot()).payload;
    expect(event.taxTotal).toEqual({ amount: '0', currency: 'INR' });
    expect(event.total).toEqual(event.subtotal);
    expect(event.taxBreakup.every((b) => b.taxAmount.amount === '0')).toBe(true);
    expect(note.total).toEqual(inr(1_000));
    expect(note.id).toBe(id);
  });
});
