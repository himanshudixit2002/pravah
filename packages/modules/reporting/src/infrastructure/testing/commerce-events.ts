import {
  ExpenseRecorded,
  GoodsReceived,
  InventoryIssued,
  StockAdjusted,
  StockLow,
  VendorBillPaid,
  VendorBillRecorded,
} from '@pravah/events';
import { SalesTestEvents, money, qty, testUuid } from './sales-events';

export { money, testUuid } from './sales-events';

/** Adds expenses, vendor bills and stock movements to the sales events. */
export class CommerceTestEvents extends SalesTestEvents {
  expense(amount: number, tax: number, at = '2026-10-20T06:30:00.000Z') {
    return ExpenseRecorded.create(
      {
        organizationId: this.organizationId,
        expenseId: testUuid('ex', this.sequence + 1),
        categoryKey: 'rent',
        amount: money(amount),
        taxAmount: money(tax),
        paidFromAccountId: null,
        at,
        receiptFileId: null,
      },
      this.meta(at),
    );
  }

  vendorBill(
    billId: string,
    lines: { kind: 'inventory' | 'expense' | 'asset'; taxable: number }[],
    at = '2026-09-01T06:30:00.000Z',
    dueAt: string | null = '2026-09-15T06:30:00.000Z',
  ) {
    const subtotal = lines.reduce((s, l) => s + l.taxable, 0);
    return VendorBillRecorded.create(
      {
        organizationId: this.organizationId,
        billId,
        billNumber: 'BILL-1',
        vendorId: testUuid('v0', 1),
        billDate: at,
        dueAt,
        subtotal: money(subtotal),
        taxTotal: money(0),
        total: money(subtotal),
        taxBreakup: [],
        lines: lines.map((l) => ({
          kind: l.kind,
          productId: null,
          expenseCategoryKey: null,
          description: l.kind,
          quantity: null,
          taxableAmount: money(l.taxable),
          taxAmount: money(0),
        })),
        reverseCharge: false,
      },
      this.meta(at),
    );
  }

  vendorBillPaid(billId: string, amount: number, at = '2026-09-10T06:30:00.000Z') {
    return VendorBillPaid.create(
      {
        organizationId: this.organizationId,
        billId,
        vendorId: testUuid('v0', 1),
        paymentId: testUuid('vp', this.sequence + 1),
        amount: money(amount),
        bankAccountId: null,
        paidAt: at,
      },
      this.meta(at),
    );
  }

  inventoryIssued(
    totalCost: number,
    sourceType: 'invoice' | 'prize' = 'invoice',
    at = '2026-10-20T06:30:00.000Z',
  ) {
    return InventoryIssued.create(
      {
        organizationId: this.organizationId,
        sourceType,
        sourceId: testUuid('d1', 1),
        lines: [],
        totalCost: money(totalCost),
      },
      this.meta(at),
    );
  }

  stockLow(
    productId: string,
    onHand: number,
    reorder: number,
    at: string,
    locationId = testUuid('b0', 1),
  ) {
    return StockLow.create(
      {
        organizationId: this.organizationId,
        locationId,
        productId,
        variantId: null,
        quantityOnHand: qty(onHand),
        reorderLevel: qty(reorder),
      },
      this.meta(at),
    );
  }

  stockAdjusted(productId: string, delta: number, at: string, locationId = testUuid('b0', 1)) {
    return StockAdjusted.create(
      {
        organizationId: this.organizationId,
        locationId,
        productId,
        variantId: null,
        movementId: testUuid('mv', this.sequence + 1),
        delta: qty(delta),
        reason: 'count',
      },
      this.meta(at),
    );
  }

  goodsReceived(productId: string, quantity: number, at: string, locationId = testUuid('b0', 1)) {
    return GoodsReceived.create(
      {
        organizationId: this.organizationId,
        receiptId: testUuid('gr', this.sequence + 1),
        purchaseOrderId: null,
        locationId,
        lines: [{ productId, variantId: null, quantity: qty(quantity), unitCost: money(100) }],
        receivedAt: at,
      },
      this.meta(at),
    );
  }
}
