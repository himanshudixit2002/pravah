import { describe, expect, it } from 'vitest';
import { buildGstin } from '../domain/gstin';
import {
  MAIN_BRANCH_A,
  PURCHASING_ORG_A,
  SECOND_BRANCH_A,
  createPurchasingTestKit,
} from '../infrastructure/test-kit';

async function sentOrder() {
  const kit = createPurchasingTestKit();
  const vendor = await kit.seedVendor({
    gstTreatment: 'registered',
    gstin: buildGstin('27', 'AAPFU0939F'),
  });
  const tea = kit.seedProduct({ name: 'Masala Chai 250g', costPrice: null });
  const created = await kit.module.useCases.createPurchaseOrder.execute(
    {
      vendorId: vendor.id,
      locationId: MAIN_BRANCH_A,
      lines: [
        {
          variantId: tea.variantId,
          quantity: '10',
          unitCost: { amount: '15000', currency: 'INR' },
        },
      ],
    },
    kit.ownerA,
  );
  if (!created.ok) throw new Error(created.error.toString());
  const sent = await kit.module.useCases.sendPurchaseOrder.execute(
    { purchaseOrderId: created.value.id, expectedVersion: 1 },
    kit.ownerA,
  );
  if (!sent.ok) throw new Error(sent.error.toString());
  const lineId = sent.value.lines[0]?.id ?? '';
  return { kit, vendor, tea, order: sent.value, lineId };
}

describe('receiving goods', () => {
  it('receives part of an order, puts the stock in and announces GoodsReceived', async () => {
    const { kit, order, lineId, tea } = await sentOrder();
    const received = await kit.module.useCases.receiveGoods.execute(
      {
        purchaseOrderId: order.id,
        vendorReference: 'DC-101',
        lines: [{ purchaseOrderLineId: lineId, quantity: '4' }],
      },
      kit.ownerA,
    );
    expect(received.ok).toBe(true);
    if (!received.ok) return;
    expect(received.value).toMatchObject({
      number: 'GRN/2026-27/0001',
      locationId: MAIN_BRANCH_A,
      vendorReference: 'DC-101',
    });
    expect(received.value.totalValue.amount).toBe('60000');
    const stored = await kit.module.queries.getPurchaseOrder.execute(
      { purchaseOrderId: order.id },
      kit.ownerA,
    );
    expect(stored.ok && stored.value.status).toBe('partially_received');
    expect(stored.ok && stored.value.lines[0]?.openQuantity.scaled).toBe('6000');
    expect(kit.inventory.onHand(tea.variantId, MAIN_BRANCH_A)).toBe(4000n);
    const events = kit.bus.ofName('GoodsReceived');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({
      purchaseOrderId: order.id,
      locationId: MAIN_BRANCH_A,
      lines: [
        {
          variantId: tea.variantId,
          quantity: { scaled: '4000', unit: 'pcs' },
          unitCost: { amount: '15000' },
        },
      ],
    });
    const rest = await kit.module.useCases.receiveGoods.execute(
      { purchaseOrderId: order.id, lines: [{ purchaseOrderLineId: lineId, quantity: '6' }] },
      kit.ownerA,
    );
    expect(rest.ok && rest.value.number).toBe('GRN/2026-27/0002');
    const done = await kit.module.queries.getPurchaseOrder.execute(
      { purchaseOrderId: order.id },
      kit.ownerA,
    );
    expect(done.ok && done.value.status).toBe('received');
  });

  it('refuses over-receipt, drafts, foreign vendors and unknown lines', async () => {
    const { kit, order, lineId, vendor } = await sentOrder();
    const over = await kit.module.useCases.receiveGoods.execute(
      { purchaseOrderId: order.id, lines: [{ purchaseOrderLineId: lineId, quantity: '11' }] },
      kit.ownerA,
    );
    expect(!over.ok && over.error.code).toBe('PURCHASING_OVER_RECEIPT');
    const other = await kit.seedVendor({ name: 'Other Vendor' });
    const mismatch = await kit.module.useCases.receiveGoods.execute(
      {
        purchaseOrderId: order.id,
        vendorId: other.id,
        lines: [{ purchaseOrderLineId: lineId, quantity: '1' }],
      },
      kit.ownerA,
    );
    expect(!mismatch.ok && mismatch.error.code).toBe('PURCHASING_VENDOR_MISMATCH');
    const unknown = await kit.module.useCases.receiveGoods.execute(
      { purchaseOrderId: order.id, lines: [{ purchaseOrderLineId: vendor.id, quantity: '1' }] },
      kit.ownerA,
    );
    expect(!unknown.ok && unknown.error.code).toBe('PURCHASING_LINE_NOT_FOUND');
    const draft = await kit.module.useCases.createPurchaseOrder.execute(
      {
        vendorId: vendor.id,
        lines: [{ variantId: order.lines[0]?.variantId ?? '', quantity: '1' }],
      },
      kit.ownerA,
    );
    if (!draft.ok) throw new Error('draft');
    const early = await kit.module.useCases.receiveGoods.execute(
      {
        purchaseOrderId: draft.value.id,
        lines: [{ purchaseOrderLineId: draft.value.lines[0]?.id ?? '', quantity: '1' }],
      },
      kit.ownerA,
    );
    expect(!early.ok && early.error.code).toBe('PURCHASING_PO_NOT_RECEIVABLE');
    expect(kit.bus.ofName('GoodsReceived')).toHaveLength(0);
  });

  it('receives standalone goods at the default branch, with batches on the advanced plan, idempotently', async () => {
    const { kit, vendor } = await sentOrder();
    const ginger = kit.seedProduct({ name: 'Ginger', unit: 'kg' });
    const input = {
      vendorId: vendor.id,
      idempotencyKey: 'grn-key-0001',
      lines: [
        {
          variantId: ginger.variantId,
          quantity: '3',
          batch: { batchNumber: 'B-77', expiryDate: '2027-03-31' },
        },
      ],
    };
    const first = await kit.module.useCases.receiveGoods.execute(input, kit.ownerA);
    expect(first.ok && first.value).toMatchObject({
      locationId: MAIN_BRANCH_A,
      purchaseOrderId: null,
    });
    expect(first.ok && first.value.lines[0]?.unitCost.amount).toBe('10000');
    const retry = await kit.module.useCases.receiveGoods.execute(input, kit.ownerA);
    expect(first.ok && retry.ok && retry.value.id === first.value.id).toBe(true);
    expect(kit.bus.ofName('GoodsReceived')).toHaveLength(1);
    kit.entitlements.deny('inventory.advanced');
    const gated = await kit.module.useCases.receiveGoods.execute(
      { ...input, idempotencyKey: 'grn-key-0002' },
      kit.ownerA,
    );
    expect(!gated.ok && gated.error.code).toBe('FEATURE_NOT_IN_PLAN');
  });

  it('checks the receiving branch and needs a vendor or an order', async () => {
    const { kit, vendor, tea } = await sentOrder();
    const scoped = kit.context({ branchIds: [SECOND_BRANCH_A] });
    const refused = await kit.module.useCases.receiveGoods.execute(
      { vendorId: vendor.id, lines: [{ variantId: tea.variantId, quantity: '1' }] },
      scoped,
    );
    expect(!refused.ok && refused.error.code).toBe('FORBIDDEN');
    const noParty = await kit.module.useCases.receiveGoods.execute(
      { lines: [{ variantId: tea.variantId, quantity: '1' }] },
      kit.ownerA,
    );
    expect(!noParty.ok && noParty.error.code).toBe('VALIDATION_FAILED');
    kit.business.set(PURCHASING_ORG_A, {
      stateCode: '27',
      defaultLocationId: null,
    });
    const noBranch = await kit.module.useCases.receiveGoods.execute(
      { vendorId: vendor.id, lines: [{ variantId: tea.variantId, quantity: '1' }] },
      kit.ownerA,
    );
    expect(!noBranch.ok && noBranch.error.code).toBe('PURCHASING_LOCATION_NOT_FOUND');
  });
});

describe('vendor bills', () => {
  async function received() {
    const setup = await sentOrder();
    const receipt = await setup.kit.module.useCases.receiveGoods.execute(
      {
        purchaseOrderId: setup.order.id,
        lines: [{ purchaseOrderLineId: setup.lineId, quantity: '10' }],
      },
      setup.kit.ownerA,
    );
    if (!receipt.ok) throw new Error(receipt.error.toString());
    return { ...setup, receipt: receipt.value, receiptLineId: receipt.value.lines[0]?.id ?? '' };
  }

  const BILL_DATE = '2026-04-10T00:00:00.000Z';

  it('records a bill from a receipt with CGST + SGST and announces VendorBillRecorded', async () => {
    const { kit, vendor, receipt, receiptLineId, order } = await received();
    const recorded = await kit.module.useCases.recordVendorBill.execute(
      {
        vendorId: vendor.id,
        vendorInvoiceNumber: 'ST/1001',
        purchaseOrderId: order.id,
        billDate: BILL_DATE,
        lines: [
          { kind: 'inventory', goodsReceiptLineId: receiptLineId },
          {
            kind: 'expense',
            expenseCategoryKey: 'transport',
            description: 'Freight',
            amount: { amount: '20000', currency: 'INR' },
            taxRateBasisPoints: 1200,
          },
        ],
      },
      kit.ownerA,
    );
    expect(recorded.ok).toBe(true);
    if (!recorded.ok) return;
    const bill = recorded.value;
    expect(bill).toMatchObject({
      number: 'BILL/2026-27/0001',
      status: 'recorded',
      reverseCharge: false,
    });
    expect(bill.dueAt).toBe('2026-05-10T00:00:00.000Z');
    expect(bill.totals).toMatchObject({
      subtotal: { amount: '170000' },
      taxTotal: { amount: '29400' },
      total: { amount: '199400' },
      amountPayable: { amount: '199400' },
    });
    expect(bill.outstanding.amount).toBe('199400');
    expect(bill.taxBreakup.map((b) => [b.taxType, b.rateBasisPoints, b.taxAmount.amount])).toEqual([
      ['CGST', '600', '1200'],
      ['CGST', '900', '13500'],
      ['SGST', '600', '1200'],
      ['SGST', '900', '13500'],
    ]);
    const event = kit.bus.ofName('VendorBillRecorded')[0];
    expect(event?.payload).toMatchObject({
      billNumber: 'BILL/2026-27/0001',
      total: { amount: '199400' },
      reverseCharge: false,
    });
    expect(event?.payload.lines.map((l) => l.kind)).toEqual(['inventory', 'expense']);
    const stored = await kit.module.queries.getGoodsReceipt.execute(
      { receiptId: receipt.id },
      kit.ownerA,
    );
    expect(stored.ok && stored.value.lines[0]?.billedQuantity.scaled).toBe('10000');
  });

  it('bills received quantities in parts and never more', async () => {
    const { kit, vendor, receiptLineId } = await received();
    const bill = (quantity: string, invoice: string) =>
      kit.module.useCases.recordVendorBill.execute(
        {
          vendorId: vendor.id,
          vendorInvoiceNumber: invoice,
          billDate: BILL_DATE,
          lines: [{ kind: 'inventory', goodsReceiptLineId: receiptLineId, quantity }],
        },
        kit.ownerA,
      );
    expect((await bill('6', 'A-1')).ok).toBe(true);
    const over = await bill('5', 'A-2');
    expect(!over.ok && over.error.code).toBe('PURCHASING_OVER_BILLED');
    expect((await bill('4', 'A-3')).ok).toBe(true);
    const none = await bill('1', 'A-4');
    expect(!none.ok && none.error.code).toBe('PURCHASING_OVER_BILLED');
  });

  it('refuses a repeated vendor invoice until the first bill is voided, which releases its receipt', async () => {
    const { kit, vendor, receiptLineId, receipt } = await received();
    const input = {
      vendorId: vendor.id,
      vendorInvoiceNumber: 'ST/1001',
      billDate: BILL_DATE,
      lines: [{ kind: 'inventory' as const, goodsReceiptLineId: receiptLineId, quantity: '2' }],
    };
    const first = await kit.module.useCases.recordVendorBill.execute(input, kit.ownerA);
    if (!first.ok) throw new Error(first.error.toString());
    const duplicate = await kit.module.useCases.recordVendorBill.execute(
      { ...input, vendorInvoiceNumber: 'st/1001' },
      kit.ownerA,
    );
    expect(!duplicate.ok && duplicate.error.code).toBe('PURCHASING_DUPLICATE_VENDOR_INVOICE');
    const voided = await kit.module.useCases.voidVendorBill.execute(
      { billId: first.value.id, expectedVersion: first.value.version, reason: 'entered twice' },
      kit.ownerA,
    );
    expect(voided.ok && voided.value).toMatchObject({
      status: 'void',
      voidReason: 'entered twice',
      outstanding: { amount: '0' },
    });
    expect(kit.bus.ofName('VendorBillVoided')[0]?.payload).toMatchObject({
      billId: first.value.id,
      reason: 'entered twice',
    });
    const stored = await kit.module.queries.getGoodsReceipt.execute(
      { receiptId: receipt.id },
      kit.ownerA,
    );
    expect(stored.ok && stored.value.lines[0]?.billedQuantity.scaled).toBe('0');
    const again = await kit.module.useCases.recordVendorBill.execute(input, kit.ownerA);
    expect(again.ok && again.value.number).toBe('BILL/2026-27/0002');
    const voidVoid = await kit.module.useCases.voidVendorBill.execute(
      { billId: first.value.id, expectedVersion: 2, reason: 'again' },
      kit.ownerA,
    );
    expect(!voidVoid.ok && voidVoid.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('saves drafts without numbers or effects, then records them', async () => {
    const { kit, vendor, receiptLineId, receipt } = await received();
    const draft = await kit.module.useCases.recordVendorBill.execute(
      {
        vendorId: vendor.id,
        billDate: BILL_DATE,
        saveAsDraft: true,
        lines: [{ kind: 'inventory', goodsReceiptLineId: receiptLineId, quantity: '1' }],
      },
      kit.ownerA,
    );
    expect(draft.ok && draft.value).toMatchObject({
      status: 'draft',
      number: null,
      outstanding: { amount: '0' },
    });
    if (!draft.ok) return;
    expect(kit.bus.ofName('VendorBillRecorded')).toHaveLength(0);
    const untouched = await kit.module.queries.getGoodsReceipt.execute(
      { receiptId: receipt.id },
      kit.ownerA,
    );
    expect(untouched.ok && untouched.value.lines[0]?.billedQuantity.scaled).toBe('0');
    const recorded = await kit.module.useCases.recordVendorBill.execute(
      {
        billId: draft.value.id,
        expectedVersion: draft.value.version,
        vendorId: vendor.id,
        billDate: BILL_DATE,
        lines: [{ kind: 'inventory', goodsReceiptLineId: receiptLineId, quantity: '3' }],
      },
      kit.ownerA,
    );
    expect(recorded.ok && recorded.value).toMatchObject({
      id: draft.value.id,
      status: 'recorded',
      number: 'BILL/2026-27/0001',
    });
    const twice = await kit.module.useCases.recordVendorBill.execute(
      {
        billId: draft.value.id,
        expectedVersion: 2,
        vendorId: vendor.id,
        billDate: BILL_DATE,
        lines: [{ kind: 'inventory', goodsReceiptLineId: receiptLineId, quantity: '1' }],
      },
      kit.ownerA,
    );
    expect(!twice.ok && twice.error.code).toBe('PURCHASING_BILL_NOT_EDITABLE');
  });

  it('computes reverse charge: the business owes the GST, the vendor only the taxable value', async () => {
    const kit = createPurchasingTestKit();
    const transporter = await kit.seedVendor({
      name: 'Goods Transport Co',
      gstTreatment: 'unregistered',
      stateCode: '29',
    });
    const recorded = await kit.module.useCases.recordVendorBill.execute(
      {
        vendorId: transporter.id,
        billDate: BILL_DATE,
        reverseCharge: true,
        lines: [
          {
            kind: 'expense',
            expenseCategoryKey: 'transport',
            description: 'GTA freight',
            amount: { amount: '100000', currency: 'INR' },
            taxRateBasisPoints: 500,
          },
        ],
      },
      kit.ownerA,
    );
    expect(recorded.ok).toBe(true);
    if (!recorded.ok) return;
    expect(recorded.value).toMatchObject({
      reverseCharge: true,
      supplierStateCode: '29',
      placeOfSupplyStateCode: '27',
      totals: {
        subtotal: { amount: '100000' },
        taxTotal: { amount: '5000' },
        total: { amount: '105000' },
        amountPayable: { amount: '100000' },
      },
      outstanding: { amount: '100000' },
    });
    expect(recorded.value.taxBreakup.map((b) => b.taxType)).toEqual(['IGST']);
    expect(kit.bus.ofName('VendorBillRecorded')[0]?.payload.reverseCharge).toBe(true);
  });

  it('puts no GST on bills of unregistered vendors without reverse charge', async () => {
    const kit = createPurchasingTestKit();
    const kirana = await kit.seedVendor({ name: 'Local Kirana', gstTreatment: 'unregistered' });
    const recorded = await kit.module.useCases.recordVendorBill.execute(
      {
        vendorId: kirana.id,
        billDate: BILL_DATE,
        lines: [
          {
            kind: 'asset',
            description: 'Display rack',
            quantity: '2',
            unitCost: { amount: '250000', currency: 'INR' },
            taxRateBasisPoints: 1800,
          },
        ],
      },
      kit.ownerA,
    );
    expect(recorded.ok && recorded.value.totals).toMatchObject({
      subtotal: { amount: '500000' },
      taxTotal: { amount: '0' },
    });
    expect(recorded.ok && recorded.value.taxBreakup).toEqual([]);
  });

  it('checks categories, catalog services, receipt vendors and orders', async () => {
    const { kit, vendor, receiptLineId } = await received();
    const service = kit.seedProduct({
      type: 'service',
      name: 'Pest control',
      hsnSac: '998531',
      taxRateBasisPoints: 1800,
      unit: 'unit',
    });
    const withService = await kit.module.useCases.recordVendorBill.execute(
      {
        vendorId: vendor.id,
        billDate: BILL_DATE,
        lines: [
          {
            kind: 'expense',
            expenseCategoryKey: 'misc',
            description: 'Pest control',
            variantId: service.variantId,
            amount: { amount: '100000', currency: 'INR' },
          },
        ],
      },
      kit.ownerA,
    );
    expect(withService.ok && withService.value.lines[0]).toMatchObject({
      hsnSac: '998531',
      taxRateBasisPoints: 1800,
      taxAmount: { amount: '18000' },
    });
    const unknownCategory = await kit.module.useCases.recordVendorBill.execute(
      {
        vendorId: vendor.id,
        billDate: BILL_DATE,
        lines: [
          {
            kind: 'expense',
            expenseCategoryKey: 'travel',
            description: 'Taxi',
            amount: { amount: '100', currency: 'INR' },
          },
        ],
      },
      kit.ownerA,
    );
    expect(!unknownCategory.ok && unknownCategory.error.code).toBe('PURCHASING_CATEGORY_NOT_FOUND');
    const other = await kit.seedVendor({ name: 'Another Supplier' });
    const foreignReceipt = await kit.module.useCases.recordVendorBill.execute(
      {
        vendorId: other.id,
        billDate: BILL_DATE,
        lines: [{ kind: 'inventory', goodsReceiptLineId: receiptLineId }],
      },
      kit.ownerA,
    );
    expect(!foreignReceipt.ok && foreignReceipt.error.code).toBe('PURCHASING_VENDOR_MISMATCH');
    const missingLine = await kit.module.useCases.recordVendorBill.execute(
      {
        vendorId: vendor.id,
        billDate: BILL_DATE,
        lines: [{ kind: 'inventory', goodsReceiptLineId: vendor.id }],
      },
      kit.ownerA,
    );
    expect(!missingLine.ok && missingLine.error.code).toBe('PURCHASING_LINE_NOT_FOUND');
    const unpriced = await kit.module.useCases.recordVendorBill.execute(
      { vendorId: vendor.id, billDate: BILL_DATE, lines: [{ kind: 'asset', description: 'Fan' }] },
      kit.ownerA,
    );
    expect(!unpriced.ok && unpriced.error.code).toBe('VALIDATION_FAILED');
  });
});
