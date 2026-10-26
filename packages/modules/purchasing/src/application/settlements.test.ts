import { describe, expect, it } from 'vitest';
import { buildGstin } from '../domain/gstin';
import {
  MAIN_BRANCH_A,
  SECOND_BRANCH_A,
  createPurchasingTestKit,
} from '../infrastructure/test-kit';

const BILL_DATE = '2026-04-10T00:00:00.000Z';

/** A vendor, 10 units received at the main branch at ₹100 and billed with 18% GST (₹1,180). */
async function billed(units = '10') {
  const kit = createPurchasingTestKit();
  const vendor = await kit.seedVendor({
    gstTreatment: 'registered',
    gstin: buildGstin('27', 'AAPFU0939F'),
  });
  const tea = kit.seedProduct({ name: 'Masala Chai 250g' });
  const receipt = await kit.module.useCases.receiveGoods.execute(
    { vendorId: vendor.id, lines: [{ variantId: tea.variantId, quantity: units }] },
    kit.ownerA,
  );
  if (!receipt.ok) throw new Error(receipt.error.toString());
  const bill = await kit.module.useCases.recordVendorBill.execute(
    {
      vendorId: vendor.id,
      vendorInvoiceNumber: 'ST/1',
      billDate: BILL_DATE,
      lines: [{ kind: 'inventory', goodsReceiptLineId: receipt.value.lines[0]?.id ?? '' }],
    },
    kit.ownerA,
  );
  if (!bill.ok) throw new Error(bill.error.toString());
  return {
    kit,
    vendor,
    tea,
    receipt: receipt.value,
    bill: bill.value,
    lineId: bill.value.lines[0]?.id ?? '',
  };
}

async function secondBill(
  kit: Awaited<ReturnType<typeof billed>>['kit'],
  vendorId: string,
  amount: string,
  invoice: string,
  dueAt: string,
) {
  const bill = await kit.module.useCases.recordVendorBill.execute(
    {
      vendorId,
      vendorInvoiceNumber: invoice,
      billDate: BILL_DATE,
      dueAt,
      lines: [
        {
          kind: 'expense',
          expenseCategoryKey: 'rent',
          description: 'Godown rent',
          amount: { amount, currency: 'INR' },
        },
      ],
    },
    kit.ownerA,
  );
  if (!bill.ok) throw new Error(bill.error.toString());
  return bill.value;
}

describe('vendor payments', () => {
  it('pays a bill in parts, one VendorBillPaid per payment, and refuses an overpayment', async () => {
    const { kit, vendor, bill } = await billed();
    const part = await kit.module.useCases.recordVendorPayment.execute(
      {
        vendorId: vendor.id,
        method: 'bank_transfer',
        bankAccountId: '99999999-0000-4000-8000-000000000001',
        reference: 'UTR123',
        allocations: [{ billId: bill.id, amount: { amount: '50000', currency: 'INR' } }],
      },
      kit.ownerA,
    );
    expect(part.ok && part.value).toHaveLength(1);
    const afterPart = await kit.module.queries.getBill.execute({ billId: bill.id }, kit.ownerA);
    expect(afterPart.ok && afterPart.value).toMatchObject({
      status: 'partially_paid',
      outstanding: { amount: '68000' },
    });
    const over = await kit.module.useCases.recordVendorPayment.execute(
      {
        vendorId: vendor.id,
        method: 'cash',
        allocations: [{ billId: bill.id, amount: { amount: '68001', currency: 'INR' } }],
      },
      kit.ownerA,
    );
    expect(!over.ok && over.error.code).toBe('PURCHASING_OVERPAYMENT');
    const rest = await kit.module.useCases.recordVendorPayment.execute(
      {
        vendorId: vendor.id,
        method: 'upi',
        allocations: [{ billId: bill.id, amount: { amount: '68000', currency: 'INR' } }],
      },
      kit.ownerA,
    );
    expect(rest.ok).toBe(true);
    const paid = await kit.module.queries.getBill.execute({ billId: bill.id }, kit.ownerA);
    expect(paid.ok && paid.value).toMatchObject({ status: 'paid', outstanding: { amount: '0' } });
    const events = kit.bus.ofName('VendorBillPaid');
    expect(events.map((e) => e.payload.amount.amount)).toEqual(['50000', '68000']);
    expect(events[0]?.payload.bankAccountId).toBe('99999999-0000-4000-8000-000000000001');
    expect(events[1]?.payload.bankAccountId).toBeNull();
    expect(new Set(events.map((e) => e.payload.paymentId)).size).toBe(2);
  });

  it('spreads an amount over the oldest due bills, each with its own payment id', async () => {
    const { kit, vendor, bill } = await billed();
    const older = await secondBill(kit, vendor.id, '30000', 'RENT-1', '2026-04-15T00:00:00.000Z');
    const paid = await kit.module.useCases.recordVendorPayment.execute(
      {
        vendorId: vendor.id,
        method: 'cheque',
        reference: '000123',
        amount: { amount: '40000', currency: 'INR' },
      },
      kit.ownerA,
    );
    expect(paid.ok).toBe(true);
    if (!paid.ok) return;
    expect(paid.value.map((p) => [p.billId, p.amount.amount])).toEqual([
      [older.id, '30000'],
      [bill.id, '10000'],
    ]);
    expect(paid.value.every((p) => p.groupId === paid.value[0]?.id)).toBe(true);
    const over = await kit.module.useCases.recordVendorPayment.execute(
      { vendorId: vendor.id, method: 'cash', amount: { amount: '108001', currency: 'INR' } },
      kit.ownerA,
    );
    expect(!over.ok && over.error.code).toBe('PURCHASING_OVERPAYMENT');
  });

  it('is idempotent by key and refuses bills of other vendors and drafts', async () => {
    const { kit, vendor, bill } = await billed();
    const input = {
      vendorId: vendor.id,
      method: 'upi' as const,
      idempotencyKey: 'pay-key-0001',
      allocations: [{ billId: bill.id, amount: { amount: '1000', currency: 'INR' } }],
    };
    const first = await kit.module.useCases.recordVendorPayment.execute(input, kit.ownerA);
    const retry = await kit.module.useCases.recordVendorPayment.execute(input, kit.ownerA);
    expect(first.ok && retry.ok && first.value[0]?.id === retry.value[0]?.id).toBe(true);
    expect(kit.bus.ofName('VendorBillPaid')).toHaveLength(1);
    const other = await kit.seedVendor({ name: 'Other Vendor' });
    const mismatch = await kit.module.useCases.recordVendorPayment.execute(
      { ...input, vendorId: other.id, idempotencyKey: undefined },
      kit.ownerA,
    );
    expect(!mismatch.ok && mismatch.error.code).toBe('PURCHASING_VENDOR_MISMATCH');
    const voidPaid = await kit.module.useCases.voidVendorBill.execute(
      { billId: bill.id, expectedVersion: 2, reason: 'mistake' },
      kit.ownerA,
    );
    expect(!voidPaid.ok && voidPaid.error.code).toBe('PURCHASING_BILL_NOT_VOIDABLE');
  });
});

describe('debit notes and returns', () => {
  it('issues a price-difference debit note that reduces the outstanding amount', async () => {
    const { kit, bill, lineId } = await billed();
    const issued = await kit.module.useCases.issueDebitNote.execute(
      {
        billId: bill.id,
        reason: 'price_difference',
        lines: [{ billLineId: lineId, amount: { amount: '10000', currency: 'INR' } }],
      },
      kit.ownerA,
    );
    expect(issued.ok && issued.value).toMatchObject({
      number: 'DN/2026-27/0001',
      totals: {
        subtotal: { amount: '10000' },
        taxTotal: { amount: '1800' },
        amountPayable: { amount: '11800' },
      },
    });
    const after = await kit.module.queries.getBill.execute({ billId: bill.id }, kit.ownerA);
    expect(after.ok && after.value).toMatchObject({
      status: 'recorded',
      amountDebited: { amount: '11800' },
      outstanding: { amount: '106200' },
    });
    expect(kit.bus.ofName('DebitNoteIssued')[0]?.payload).toMatchObject({
      reason: 'price_difference',
      total: { amount: '11800' },
    });
    expect(kit.inventory.movements.filter((m) => m.kind === 'return_to_vendor')).toHaveLength(0);
  });

  it('caps a debit note at what is left of the line and of the bill', async () => {
    const { kit, vendor, bill, lineId } = await billed();
    const tooMuch = await kit.module.useCases.issueDebitNote.execute(
      { billId: bill.id, reason: 'shortage', lines: [{ billLineId: lineId, quantity: '11' }] },
      kit.ownerA,
    );
    expect(!tooMuch.ok && tooMuch.error.code).toBe('PURCHASING_DEBIT_AMOUNT_EXCEEDED');
    await kit.module.useCases.recordVendorPayment.execute(
      {
        vendorId: vendor.id,
        method: 'upi',
        allocations: [{ billId: bill.id, amount: { amount: '100000', currency: 'INR' } }],
      },
      kit.ownerA,
    );
    const aboveOutstanding = await kit.module.useCases.issueDebitNote.execute(
      { billId: bill.id, reason: 'damaged', lines: [{ billLineId: lineId, quantity: '2' }] },
      kit.ownerA,
    );
    expect(!aboveOutstanding.ok && aboveOutstanding.error.code).toBe(
      'PURCHASING_DEBIT_EXCEEDS_OUTSTANDING',
    );
    const settling = await kit.module.useCases.issueDebitNote.execute(
      {
        billId: bill.id,
        reason: 'damaged',
        lines: [{ billLineId: lineId, amount: { amount: '15254', currency: 'INR' } }],
      },
      kit.ownerA,
    );
    expect(settling.ok && settling.value.totals.amountPayable.amount).toBe('18000');
    const after = await kit.module.queries.getBill.execute({ billId: bill.id }, kit.ownerA);
    expect(after.ok && after.value).toMatchObject({ status: 'paid', outstanding: { amount: '0' } });
  });

  it('returns goods to the vendor: debit note and stock out of the receipt location in one write', async () => {
    const { kit, bill, lineId, receipt, tea } = await billed();
    const owner = kit.ownerA;
    const returned = await kit.module.useCases.returnToVendor.execute(
      { billId: bill.id, notes: 'broken seals', lines: [{ billLineId: lineId, quantity: '2' }] },
      owner,
    );
    expect(returned.ok).toBe(true);
    if (!returned.ok) return;
    expect(returned.value).toMatchObject({ reason: 'return', notes: 'broken seals' });
    expect(returned.value.lines[0]).toMatchObject({
      returnedQuantity: { scaled: '2000' },
      locationId: MAIN_BRANCH_A,
    });
    expect(kit.inventory.onHand(tea.variantId, MAIN_BRANCH_A)).toBe(8000n);
    const movement = kit.inventory.movements.find((m) => m.kind === 'return_to_vendor');
    expect(movement?.reason).toBe('Returned to vendor: DN/2026-27/0001');
    const event = kit.bus.ofName('DebitNoteIssued')[0];
    expect(event?.payload.lines[0]).toMatchObject({
      kind: 'inventory',
      returnedQuantity: { scaled: '2000', unit: 'pcs' },
    });
    const stored = await kit.module.queries.getGoodsReceipt.execute(
      { receiptId: receipt.id },
      owner,
    );
    expect(stored.ok && stored.value.lines[0]?.returnedQuantity.scaled).toBe('2000');
  });

  it('needs inventory.adjust and access to the receipt branch to return goods', async () => {
    const { kit, bill, lineId } = await billed();
    const buyer = kit.context({ permissions: ['purchase.manage'] });
    const refused = await kit.module.useCases.returnToVendor.execute(
      { billId: bill.id, lines: [{ billLineId: lineId, quantity: '1' }] },
      buyer,
    );
    expect(!refused.ok && refused.error.code).toBe('FORBIDDEN');
    const elsewhere = kit.context({
      permissions: ['purchase.manage', 'inventory.adjust'],
      branchIds: [SECOND_BRANCH_A],
    });
    const wrongBranch = await kit.module.useCases.returnToVendor.execute(
      { billId: bill.id, lines: [{ billLineId: lineId, quantity: '1' }] },
      elsewhere,
    );
    expect(!wrongBranch.ok && wrongBranch.error.code).toBe('FORBIDDEN');
    const missingBill = await kit.module.useCases.issueDebitNote.execute(
      { billId: lineId, reason: 'other', lines: [{ billLineId: lineId, quantity: '1' }] },
      kit.ownerA,
    );
    expect(!missingBill.ok && missingBill.error.code).toBe('PURCHASING_BILL_NOT_FOUND');
  });
});
