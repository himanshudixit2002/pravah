import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  FIXTURE_NOW,
  FIXTURE_ORG,
  aRecordedBill,
  billContent,
  fixtureId,
  inr,
  qty,
} from './testing/fixtures';
import { type VendorId } from './types';
import {
  applyDebit,
  applyPayment,
  daysOverdue,
  draftVendorBill,
  dueReminderStage,
  isOverdue,
  markReminded,
  outstandingOf,
  recordBill,
  reviseDraftBill,
  vendorBillMachine,
  voidBill,
} from './vendor-bill';

const VENDOR = fixtureId<'VendorId'>() as VendorId;
const DAY = 86_400_000;
const later = (days: number) => new Date(FIXTURE_NOW.getTime() + days * DAY);

describe('vendor bill state machine', () => {
  it('allows void only before money moved and settling from recorded or partly paid', () => {
    expect(vendorBillMachine.canTransition('draft', 'record')).toBe(true);
    expect(vendorBillMachine.canTransition('recorded', 'void')).toBe(true);
    expect(vendorBillMachine.canTransition('partially_paid', 'void')).toBe(false);
    expect(vendorBillMachine.canTransition('recorded', 'settle')).toBe(true);
    expect(vendorBillMachine.isTerminal('paid')).toBe(true);
    expect(vendorBillMachine.isTerminal('void')).toBe(true);
  });
});

describe('vendor bill content', () => {
  it('drafts a bill with consistent totals: 2 x 100 + 18% GST = 236', () => {
    const draft = draftVendorBill({
      id: fixtureId(),
      organizationId: FIXTURE_ORG,
      content: billContent(VENDOR, [{}]),
      now: FIXTURE_NOW,
    });
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;
    expect(draft.value.status).toBe('draft');
    expect(draft.value.number).toBeNull();
    expect(draft.value.totals.subtotal.amount).toBe(20_000n);
    expect(draft.value.totals.taxTotal.amount).toBe(3_600n);
    expect(draft.value.totals.total.amount).toBe(23_600n);
    expect(draft.value.totals.amountPayable.amount).toBe(23_600n);
    expect(
      draft.value.taxBreakup.map((b) => [b.taxType, b.rateBasisPoints, b.taxAmount.amount]),
    ).toEqual([
      ['CGST', 900n, 1_800n],
      ['SGST', 900n, 1_800n],
    ]);
  });

  it('owes only the taxable value under reverse charge', () => {
    const content = billContent(VENDOR, [{ kind: 'expense', quantity: null, amount: 1_000 }], {
      taxContext: {
        supplierStateCode: '27',
        placeOfSupplyStateCode: '27',
        chargesGst: false,
        reverseCharge: true,
      },
    });
    expect(content.totals.amountPayable.amount).toBe(100_000n);
    expect(content.totals.total.amount).toBe(118_000n);
    expect(outstandingOf(aRecordedBill(content)).amount).toBe(100_000n);
  });

  it('refuses inconsistent or incomplete content', () => {
    const base = billContent(VENDOR, [{}]);
    const draft = (content: typeof base) =>
      draftVendorBill({ id: fixtureId(), organizationId: FIXTURE_ORG, content, now: FIXTURE_NOW });
    const tampered = { ...base, totals: { ...base.totals, total: inr(1) } };
    expect(!draft(tampered).ok && draft(tampered).ok === false).toBe(true);
    const tamperedResult = draft(tampered);
    expect(!tamperedResult.ok && tamperedResult.error.code).toBe('PURCHASING_TOTALS_MISMATCH');
    const firstLine = base.lines[0];
    if (firstLine === undefined) throw new Error('line');
    const noReceipt = draft({ ...base, lines: [{ ...firstLine, goodsReceiptLineId: null }] });
    expect(!noReceipt.ok && noReceipt.error.code).toBe('PURCHASING_RECEIPT_LINE_REQUIRED');
    const twice = draft({
      ...base,
      lines: [firstLine, { ...firstLine, id: fixtureId(), lineNo: 2 }],
    });
    expect(twice.ok).toBe(false);
    const expense = billContent(VENDOR, [{ kind: 'expense', quantity: null }]);
    const expenseLine = expense.lines[0];
    if (expenseLine === undefined) throw new Error('line');
    const noCategory = draft({ ...expense, lines: [{ ...expenseLine, expenseCategoryKey: null }] });
    expect(!noCategory.ok && noCategory.error.code).toBe('PURCHASING_CATEGORY_REQUIRED');
    expect(draft({ ...base, lines: [] }).ok).toBe(false);
    expect(draft({ ...base, dueAt: later(-1) }).ok).toBe(false);
    const asset = billContent(VENDOR, [{ kind: 'asset', quantity: null }]);
    const assetLine = asset.lines[0];
    if (assetLine === undefined) throw new Error('line');
    expect(draft({ ...asset, lines: [{ ...assetLine, expenseCategoryKey: 'rent' }] }).ok).toBe(
      false,
    );
    expect(draft({ ...asset, lines: [{ ...assetLine, unitCost: inr(5) }] }).ok).toBe(false);
  });

  it('revises and records drafts only', () => {
    const created = draftVendorBill({
      id: fixtureId(),
      organizationId: FIXTURE_ORG,
      content: billContent(VENDOR, [{}]),
      now: FIXTURE_NOW,
    });
    if (!created.ok) throw new Error('draft');
    const revised = reviseDraftBill(
      created.value,
      billContent(VENDOR, [{ quantity: 3 }]),
      later(1),
    );
    expect(revised.ok && revised.value.totals.subtotal.amount).toBe(30_000n);
    const recorded = recordBill(created.value, later(1));
    expect(recorded.ok && recorded.value).toMatchObject({
      status: 'recorded',
      recordedAt: later(1),
    });
    if (!recorded.ok) return;
    expect(recordBill(recorded.value, later(2)).ok).toBe(false);
    const late = reviseDraftBill(recorded.value, billContent(VENDOR, [{}]), later(2));
    expect(!late.ok && late.error.code).toBe('PURCHASING_BILL_NOT_EDITABLE');
  });
});

describe('payments and debits on a bill', () => {
  const recorded = () => aRecordedBill(billContent(VENDOR, [{ quantity: 10, unitCost: 100 }]));

  it('moves to partially paid, then paid, and refuses an overpayment', () => {
    const bill = recorded();
    expect(outstandingOf(bill).amount).toBe(118_000n);
    const part = applyPayment(bill, inr(500), later(1));
    expect(part.ok && part.value.status).toBe('partially_paid');
    if (!part.ok) return;
    const over = applyPayment(part.value, inr(681), later(1));
    expect(!over.ok && over.error.code).toBe('PURCHASING_OVERPAYMENT');
    const rest = applyPayment(part.value, inr(680), later(1));
    expect(rest.ok && rest.value.status).toBe('paid');
    if (!rest.ok) return;
    expect(outstandingOf(rest.value).isZero()).toBe(true);
    const again = applyPayment(rest.value, inr(1), later(2));
    expect(!again.ok && again.error.code).toBe('PURCHASING_BILL_NOT_PAYABLE');
    expect(applyPayment(bill, inr(0), later(1)).ok).toBe(false);
  });

  it('caps debits per line and by the outstanding amount, settling at zero', () => {
    const bill = recorded();
    const lineId = bill.lines[0]?.id ?? asId('x');
    const debit = applyDebit(
      bill,
      [{ lineId, quantity: qty(2), taxableAmount: inr(200), taxAmount: inr(36) }],
      inr(236),
      later(1),
    );
    expect(debit.ok).toBe(true);
    if (!debit.ok) return;
    expect(debit.value.status).toBe('recorded');
    expect(debit.value.amountDebited.amount).toBe(23_600n);
    expect(debit.value.lines[0]?.debitedQuantity?.toDecimalString()).toBe('2');
    const tooMany = applyDebit(
      debit.value,
      [{ lineId, quantity: qty(9), taxableAmount: inr(900), taxAmount: inr(162) }],
      inr(1_062),
      later(1),
    );
    expect(!tooMany.ok && tooMany.error.code).toBe('PURCHASING_DEBIT_AMOUNT_EXCEEDED');
    const tooManyUnits = applyDebit(
      debit.value,
      [{ lineId, quantity: qty(9), taxableAmount: inr(100), taxAmount: inr(18) }],
      inr(118),
      later(1),
    );
    expect(!tooManyUnits.ok && tooManyUnits.error.code).toBe('PURCHASING_DEBIT_QUANTITY_EXCEEDED');
    // 1180 payable - 236 debited - 826 paid leaves 118 outstanding.
    const paid = applyPayment(debit.value, inr(826), later(1));
    if (!paid.ok) throw new Error('pay');
    expect(paid.value.status).toBe('partially_paid');
    const aboveOutstanding = applyDebit(
      paid.value,
      [{ lineId, quantity: null, taxableAmount: inr(200), taxAmount: inr(36) }],
      inr(236),
      later(1),
    );
    expect(!aboveOutstanding.ok && aboveOutstanding.error.code).toBe(
      'PURCHASING_DEBIT_EXCEEDS_OUTSTANDING',
    );
    const settle = applyDebit(
      paid.value,
      [{ lineId, quantity: null, taxableAmount: inr(100), taxAmount: inr(18) }],
      inr(118),
      later(1),
    );
    expect(settle.ok && settle.value.status).toBe('paid');
    if (!settle.ok) return;
    const afterSettled = applyDebit(
      settle.value,
      [{ lineId, quantity: null, taxableAmount: inr(1), taxAmount: inr(0) }],
      inr(1),
      later(2),
    );
    expect(!afterSettled.ok && afterSettled.error.code).toBe(
      'PURCHASING_DEBIT_EXCEEDS_OUTSTANDING',
    );
    const unknown = applyDebit(
      bill,
      [{ lineId: fixtureId(), quantity: null, taxableAmount: inr(1), taxAmount: inr(0) }],
      inr(1),
      later(1),
    );
    expect(!unknown.ok && unknown.error.code).toBe('PURCHASING_LINE_NOT_FOUND');
    const onDraft = applyDebit({ ...bill, status: 'draft' }, [], inr(1), later(1));
    expect(!onDraft.ok && onDraft.error.code).toBe('PURCHASING_BILL_NOT_PAYABLE');
  });

  it('voids untouched bills only, with a reason', () => {
    const bill = recorded();
    const voided = voidBill(bill, ' duplicate entry ', later(1));
    expect(voided.ok && voided.value).toMatchObject({
      status: 'void',
      voidReason: 'duplicate entry',
    });
    expect(voidBill(bill, '  ', later(1)).ok).toBe(false);
    const paid = applyPayment(bill, inr(1), later(1));
    if (!paid.ok) throw new Error('pay');
    const refused = voidBill(paid.value, 'oops', later(1));
    expect(!refused.ok && refused.error.code).toBe('PURCHASING_BILL_NOT_VOIDABLE');
  });
});

describe('due dates and reminders', () => {
  const bill = aRecordedBill(billContent(VENDOR, [{}], { dueAt: later(10) }));

  it('is overdue only after the due date while something is outstanding', () => {
    expect(isOverdue(bill, later(9))).toBe(false);
    expect(isOverdue(bill, later(11))).toBe(true);
    expect(daysOverdue(bill, later(25))).toBe(15);
    expect(daysOverdue(bill, later(5))).toBe(0);
    expect(isOverdue({ ...bill, status: 'paid' }, later(11))).toBe(false);
  });

  it('announces due soon, then overdue, each once', () => {
    expect(dueReminderStage(bill, later(1), 3)).toBeNull();
    expect(dueReminderStage(bill, later(8), 3)).toBe('due_soon');
    const reminded = markReminded(bill, 'due_soon', later(8));
    expect(dueReminderStage(reminded, later(9), 3)).toBeNull();
    expect(dueReminderStage(reminded, later(11), 3)).toBe('overdue');
    expect(dueReminderStage(markReminded(reminded, 'overdue', later(11)), later(12), 3)).toBeNull();
    expect(dueReminderStage({ ...bill, dueAt: null }, later(30), 3)).toBeNull();
  });
});
