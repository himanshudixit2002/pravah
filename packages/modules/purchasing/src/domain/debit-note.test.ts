import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { buildDebitNote, planDebitNote, returnedLines, type DebitLinePlan } from './debit-note';
import {
  FIXTURE_NOW,
  FIXTURE_ORG,
  aRecordedBill,
  billContent,
  fixtureId,
  inr,
  intraStateTax,
  qty,
} from './testing/fixtures';
import { type VendorBillProps } from './vendor-bill';
import { type VendorId } from './types';

const VENDOR = fixtureId<'VendorId'>() as VendorId;
const LOCATION = asId<'BranchId'>('30000000-0000-4000-8000-000000000001');

function bill(): VendorBillProps {
  return aRecordedBill(
    billContent(VENDOR, [
      { quantity: 10, unitCost: 100 },
      { kind: 'expense', quantity: null, amount: 500, categoryKey: 'transport' },
    ]),
  );
}

function taxedDraft(target: VendorBillProps, plans: readonly DebitLinePlan[]) {
  const { taxes, breakup } = intraStateTax(
    plans.map((p) => ({
      taxableAmount: p.taxableAmount,
      taxRateBasisPoints: p.billLine.taxRateBasisPoints,
    })),
  );
  return {
    id: fixtureId<'DebitNoteId'>(),
    organizationId: FIXTURE_ORG,
    bill: target,
    lines: plans.map((p, i) => ({
      ...p,
      id: fixtureId<'DebitNoteLineId'>(),
      taxAmount: taxes[i] ?? inr(0),
      locationId: p.returnedQuantity === null ? null : LOCATION,
    })),
    taxBreakup: breakup,
    reason: 'return' as const,
    notes: ' damaged in transit ',
    issuedAt: FIXTURE_NOW,
    now: FIXTURE_NOW,
  };
}

describe('debit note planning', () => {
  it('prices a quantity at the bill line unit cost and a value as given', () => {
    const target = bill();
    const [stock, expense] = target.lines;
    if (stock === undefined || expense === undefined) throw new Error('lines');
    const planned = planDebitNote(
      target,
      [
        { billLineId: stock.id, quantity: qty(3), amount: null },
        { billLineId: expense.id, quantity: null, amount: inr(50) },
      ],
      false,
    );
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    expect(planned.value.map((p) => p.taxableAmount.amount)).toEqual([30_000n, 5_000n]);
    expect(planned.value.every((p) => p.returnedQuantity === null)).toBe(true);
  });

  it('returns goods only on stock lines priced by quantity', () => {
    const target = bill();
    const [stock, expense] = target.lines;
    if (stock === undefined || expense === undefined) throw new Error('lines');
    const returned = planDebitNote(
      target,
      [{ billLineId: stock.id, quantity: qty(2), amount: null }],
      true,
    );
    expect(returned.ok && returned.value[0]?.returnedQuantity?.toDecimalString()).toBe('2');
    const notStock = planDebitNote(
      target,
      [{ billLineId: expense.id, quantity: null, amount: inr(1) }],
      true,
    );
    expect(!notStock.ok && notStock.error.code).toBe('PURCHASING_RETURN_NOT_STOCK');
    const byValue = planDebitNote(
      target,
      [{ billLineId: stock.id, quantity: null, amount: inr(1) }],
      true,
    );
    expect(!byValue.ok && byValue.error.code).toBe('PURCHASING_RETURN_NOT_STOCK');
  });

  it('refuses empty, repeated, unknown and ambiguous requests', () => {
    const target = bill();
    const stock = target.lines[0];
    const expense = target.lines[1];
    if (stock === undefined || expense === undefined) throw new Error('lines');
    expect(planDebitNote(target, [], false).ok).toBe(false);
    const repeat = { billLineId: stock.id, quantity: qty(1), amount: null };
    expect(planDebitNote(target, [repeat, repeat], false).ok).toBe(false);
    const unknown = planDebitNote(
      target,
      [{ billLineId: fixtureId(), quantity: qty(1), amount: null }],
      false,
    );
    expect(!unknown.ok && unknown.error.code).toBe('PURCHASING_LINE_NOT_FOUND');
    expect(
      planDebitNote(target, [{ billLineId: stock.id, quantity: qty(1), amount: inr(1) }], false).ok,
    ).toBe(false);
    expect(
      planDebitNote(target, [{ billLineId: stock.id, quantity: null, amount: null }], false).ok,
    ).toBe(false);
    const qtyOnAmountLine = planDebitNote(
      target,
      [{ billLineId: expense.id, quantity: qty(1), amount: null }],
      false,
    );
    expect(!qtyOnAmountLine.ok && qtyOnAmountLine.error.code).toBe(
      'PURCHASING_DEBIT_QUANTITY_EXCEEDED',
    );
    expect(
      planDebitNote(target, [{ billLineId: stock.id, quantity: qty(1, 'kg'), amount: null }], false)
        .ok,
    ).toBe(false);
    expect(
      planDebitNote(target, [{ billLineId: expense.id, quantity: null, amount: inr(0) }], false).ok,
    ).toBe(false);
  });
});

describe('debit note building', () => {
  it('builds the note and reduces the bill in one step', () => {
    const target = bill();
    const stock = target.lines[0];
    if (stock === undefined) throw new Error('line');
    const plans = planDebitNote(
      target,
      [{ billLineId: stock.id, quantity: qty(2), amount: null }],
      true,
    );
    if (!plans.ok) throw new Error(plans.error.toString());
    const built = buildDebitNote(taxedDraft(target, plans.value));
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const { note, bill: reduced } = built.value;
    expect(note.totals.subtotal.amount).toBe(20_000n);
    expect(note.totals.taxTotal.amount).toBe(3_600n);
    expect(note.totals.amountPayable.amount).toBe(23_600n);
    expect(note.notes).toBe('damaged in transit');
    expect(note.lines[0]).toMatchObject({ kind: 'inventory', locationId: LOCATION, lineNo: 1 });
    expect(returnedLines(note)).toHaveLength(1);
    expect(reduced.amountDebited.amount).toBe(23_600n);
    expect(reduced.lines[0]?.debitedQuantity?.toDecimalString()).toBe('2');
  });

  it('enforces the caps against the bill', () => {
    const target = bill();
    const stock = target.lines[0];
    if (stock === undefined) throw new Error('line');
    const plans = planDebitNote(
      target,
      [{ billLineId: stock.id, quantity: qty(11), amount: null }],
      false,
    );
    if (!plans.ok) throw new Error('plan');
    const tooMuch = buildDebitNote(taxedDraft(target, plans.value));
    expect(!tooMuch.ok && tooMuch.error.code).toBe('PURCHASING_DEBIT_AMOUNT_EXCEEDED');
    const early = buildDebitNote({
      ...taxedDraft(target, plans.value),
      issuedAt: new Date(FIXTURE_NOW.getTime() - 1),
    });
    expect(early.ok).toBe(false);
  });

  it('needs a location for returned goods and consistent taxes', () => {
    const target = bill();
    const stock = target.lines[0];
    if (stock === undefined) throw new Error('line');
    const plans = planDebitNote(
      target,
      [{ billLineId: stock.id, quantity: qty(1), amount: null }],
      true,
    );
    if (!plans.ok) throw new Error('plan');
    const draft = taxedDraft(target, plans.value);
    const noLocation = buildDebitNote({
      ...draft,
      lines: draft.lines.map((l) => ({ ...l, locationId: null })),
    });
    expect(!noLocation.ok && noLocation.error.code).toBe('PURCHASING_RETURN_NOT_STOCK');
    const badTax = buildDebitNote({ ...draft, taxBreakup: [] });
    expect(!badTax.ok && badTax.error.code).toBe('PURCHASING_TOTALS_MISMATCH');
  });
});
