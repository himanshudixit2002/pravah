import { EventCatalog } from '@pravah/events';
import { asId, type BranchId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { buildDebitNote, planDebitNote } from './debit-note';
import {
  debitNoteIssuedEvent,
  expenseRecordedEvent,
  goodsReceivedEvent,
  vendorBillDueEvent,
  vendorBillPaidEvent,
  vendorBillRecordedEvent,
  vendorBillVoidedEvent,
  type PendingEvent,
} from './events';
import { buildExpense } from './expense';
import { buildGoodsReceipt } from './goods-receipt';
import { documentTotals } from './taxes';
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
import { type VendorId } from './types';
import { voidBill } from './vendor-bill';

const VENDOR = fixtureId<'VendorId'>() as VendorId;
const LOCATION = asId<'BranchId'>('30000000-0000-4000-8000-000000000001') as BranchId;

/** Every payload must satisfy the catalog schema the consumers (accounting, reporting) parse. */
function expectValid(event: PendingEvent): void {
  const parsed = EventCatalog[event.name].schema.safeParse(event.payload);
  expect(parsed.success, JSON.stringify(parsed.error?.issues ?? [])).toBe(true);
}

describe('event payloads', () => {
  it('GoodsReceived carries every line with its unit cost', () => {
    const receipt = buildGoodsReceipt({
      id: fixtureId(),
      organizationId: FIXTURE_ORG,
      vendorId: VENDOR,
      purchaseOrderId: null,
      locationId: LOCATION,
      receivedAt: FIXTURE_NOW,
      vendorReference: null,
      notes: null,
      currency: 'INR',
      lines: [
        {
          id: fixtureId(),
          purchaseOrderLineId: null,
          productId: asId('20000000-0000-4000-8000-000000000001'),
          variantId: asId('20000000-0000-4000-8000-000000000002'),
          description: 'Tea',
          hsnSac: null,
          quantity: qty(2),
          unitCost: inr(150),
          batch: null,
        },
      ],
      now: FIXTURE_NOW,
    });
    if (!receipt.ok) throw new Error('receipt');
    const event = goodsReceivedEvent(receipt.value);
    expectValid(event);
    expect(event.payload.lines[0]).toEqual({
      productId: '20000000-0000-4000-8000-000000000001',
      variantId: '20000000-0000-4000-8000-000000000002',
      quantity: { scaled: '2000', unit: 'pcs' },
      unitCost: { amount: '15000', currency: 'INR' },
    });
    expect(event.payload.locationId).toBe(LOCATION);
  });

  it('VendorBillRecorded balances for accounting: lines + breakup = total, reverse charge flagged', () => {
    const bill = aRecordedBill(
      billContent(VENDOR, [
        { quantity: 2, unitCost: 150 },
        { kind: 'expense', quantity: null, amount: 200, categoryKey: 'rent' },
      ]),
    );
    const event = vendorBillRecordedEvent(bill);
    expectValid(event);
    const p = event.payload;
    const lineTaxable = p.lines.reduce((acc, l) => acc + BigInt(l.taxableAmount.amount), 0n);
    const breakupTax = p.taxBreakup.reduce((acc, b) => acc + BigInt(b.taxAmount.amount), 0n);
    expect(lineTaxable).toBe(BigInt(p.subtotal.amount));
    expect(breakupTax).toBe(BigInt(p.taxTotal.amount));
    expect(BigInt(p.total.amount)).toBe(BigInt(p.subtotal.amount) + BigInt(p.taxTotal.amount));
    expect(p.lines.map((l) => [l.kind, l.expenseCategoryKey])).toEqual([
      ['inventory', null],
      ['expense', 'rent'],
    ]);
    expect(p.reverseCharge).toBe(false);
    expect(() => vendorBillRecordedEvent({ ...bill, number: null })).toThrow(/no number/);
  });

  it('VendorBillPaid, VendorBillVoided and VendorBillDue match the catalog', () => {
    const bill = aRecordedBill(billContent(VENDOR, [{}]));
    expectValid(
      vendorBillPaidEvent({
        id: fixtureId(),
        organizationId: FIXTURE_ORG,
        groupId: fixtureId(),
        vendorId: VENDOR,
        billId: bill.id,
        amount: inr(100),
        method: 'upi',
        bankAccountId: null,
        reference: 'UTR123',
        paidAt: FIXTURE_NOW,
        notes: null,
        createdAt: FIXTURE_NOW,
      }),
    );
    const voided = voidBill(bill, 'entered twice', FIXTURE_NOW);
    if (!voided.ok) throw new Error('void');
    const voidEvent = vendorBillVoidedEvent(voided.value);
    expectValid(voidEvent);
    expect(voidEvent.payload.reason).toBe('entered twice');
    const due = vendorBillDueEvent(bill, 'overdue');
    expectValid(due);
    expect(due.payload).toMatchObject({
      overdue: true,
      outstanding: { amount: '23600', currency: 'INR' },
    });
  });

  it('DebitNoteIssued carries returned quantities', () => {
    const bill = aRecordedBill(billContent(VENDOR, [{ quantity: 5, unitCost: 100 }]));
    const line = bill.lines[0];
    if (line === undefined) throw new Error('line');
    const plans = planDebitNote(
      bill,
      [{ billLineId: line.id, quantity: qty(1), amount: null }],
      true,
    );
    if (!plans.ok) throw new Error('plan');
    const { taxes, breakup } = intraStateTax([
      { taxableAmount: inr(100), taxRateBasisPoints: 1800 },
    ]);
    const built = buildDebitNote({
      id: fixtureId(),
      organizationId: FIXTURE_ORG,
      bill,
      lines: plans.value.map((p) => ({
        ...p,
        id: fixtureId(),
        taxAmount: taxes[0] ?? inr(0),
        locationId: LOCATION,
      })),
      taxBreakup: breakup,
      reason: 'return',
      notes: null,
      issuedAt: FIXTURE_NOW,
      now: FIXTURE_NOW,
    });
    if (!built.ok) throw new Error(built.error.toString());
    const event = debitNoteIssuedEvent({ ...built.value.note, number: 'DN/2026-27/0001' });
    expectValid(event);
    expect(event.payload.lines[0]?.returnedQuantity).toEqual({ scaled: '1000', unit: 'pcs' });
    expect(event.payload.total).toEqual({ amount: '11800', currency: 'INR' });
  });

  it('ExpenseRecorded splits the taxable amount from the GST input', () => {
    const { taxes, breakup } = intraStateTax([
      { taxableAmount: inr(500), taxRateBasisPoints: 1800 },
    ]);
    const expense = buildExpense({
      id: fixtureId(),
      organizationId: FIXTURE_ORG,
      categoryKey: 'software',
      description: 'Accounting app',
      vendorId: null,
      payeeName: null,
      branchId: null,
      at: FIXTURE_NOW,
      currency: 'INR',
      taxRateBasisPoints: 1800,
      totals: documentTotals(
        [{ taxableAmount: inr(500), taxAmount: taxes[0] ?? inr(0) }],
        'INR',
        false,
      ),
      taxBreakup: breakup,
      method: 'card',
      paidFromAccountId: null,
      reference: null,
      receiptFileId: null,
      recurringExpenseId: null,
      occurrenceOn: null,
      now: FIXTURE_NOW,
    });
    if (!expense.ok) throw new Error('expense');
    const event = expenseRecordedEvent(expense.value);
    expectValid(event);
    expect(event.payload).toMatchObject({
      amount: { amount: '50000' },
      taxAmount: { amount: '9000' },
      categoryKey: 'software',
    });
  });
});
