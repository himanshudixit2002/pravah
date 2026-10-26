import { Money, asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  buildGoodsReceipt,
  matchReceiptToOrder,
  unbilledQuantity,
  type ReceiptLineDraft,
} from './goods-receipt';
import { isoDate } from './dates';
import {
  cancelPurchaseOrder,
  closePurchaseOrder,
  draftPurchaseOrder,
  openQuantity,
  purchaseOrderMachine,
  receiveAgainstOrder,
  revisePurchaseOrder,
  sendPurchaseOrder,
  type PurchaseOrderContent,
  type PurchaseOrderLine,
  type PurchaseOrderProps,
} from './purchase-order';
import { documentTotals } from './taxes';
import { FIXTURE_NOW, FIXTURE_ORG, fixtureId, inr, qty } from './testing/fixtures';
import { type PurchaseOrderLineId, type VendorId } from './types';

const VENDOR = fixtureId<'VendorId'>() as VendorId;
const LINE_A = asId<'PurchaseOrderLineId'>(
  '10000000-0000-4000-8000-00000000000a',
) as PurchaseOrderLineId;
const LINE_B = asId<'PurchaseOrderLineId'>(
  '10000000-0000-4000-8000-00000000000b',
) as PurchaseOrderLineId;

function line(id: PurchaseOrderLineId, quantity: number, lineNo: number): PurchaseOrderLine {
  return {
    id,
    lineNo,
    productId: asId('20000000-0000-4000-8000-000000000001'),
    variantId: asId(`20000000-0000-4000-8000-00000000000${lineNo}`),
    description: `Item ${lineNo}`,
    hsnSac: '0902',
    quantity: qty(quantity),
    unitCost: inr(100),
    taxRateBasisPoints: 500,
    cessBasisPoints: 0,
    taxableAmount: inr(100 * quantity),
    taxAmount: inr(5 * quantity),
    receivedQuantity: qty(0),
  };
}

function content(
  lines: PurchaseOrderLine[] = [line(LINE_A, 10, 1), line(LINE_B, 4, 2)],
): PurchaseOrderContent {
  return {
    vendorId: VENDOR,
    locationId: null,
    orderedAt: FIXTURE_NOW,
    expectedAt: null,
    currency: 'INR',
    notes: null,
    lines,
    taxBreakup: [],
    totals: documentTotals(lines, 'INR', false),
  };
}

function sentOrder(): PurchaseOrderProps {
  const draft = draftPurchaseOrder({
    id: fixtureId(),
    organizationId: FIXTURE_ORG,
    content: content(),
    now: FIXTURE_NOW,
  });
  if (!draft.ok) throw new Error(draft.error.toString());
  const sent = sendPurchaseOrder(draft.value, FIXTURE_NOW);
  if (!sent.ok) throw new Error(sent.error.toString());
  return sent.value;
}

describe('purchase order state machine', () => {
  it('declares every transition explicitly', () => {
    expect(purchaseOrderMachine.canTransition('draft', 'send')).toBe(true);
    expect(purchaseOrderMachine.canTransition('draft', 'receive_part')).toBe(false);
    expect(purchaseOrderMachine.canTransition('partially_received', 'cancel')).toBe(false);
    expect(purchaseOrderMachine.canTransition('received', 'close')).toBe(true);
    expect(purchaseOrderMachine.isTerminal('closed')).toBe(true);
    expect(purchaseOrderMachine.isTerminal('cancelled')).toBe(true);
    const refused = purchaseOrderMachine.transition('cancelled', 'send');
    expect(!refused.ok && refused.error.code).toBe('INVALID_STATE_TRANSITION');
  });
});

describe('purchase order', () => {
  it('starts as an unnumbered draft and validates its lines', () => {
    const draft = draftPurchaseOrder({
      id: fixtureId(),
      organizationId: FIXTURE_ORG,
      content: content(),
      now: FIXTURE_NOW,
    });
    expect(draft.ok && draft.value).toMatchObject({ status: 'draft', number: null, version: 1 });
    const empty = draftPurchaseOrder({
      id: fixtureId(),
      organizationId: FIXTURE_ORG,
      content: content([]),
      now: FIXTURE_NOW,
    });
    expect(!empty.ok && empty.error.code).toBe('PURCHASING_EMPTY_DOCUMENT');
    const zero = draftPurchaseOrder({
      id: fixtureId(),
      organizationId: FIXTURE_ORG,
      content: content([{ ...line(LINE_A, 1, 1), quantity: qty(0) }]),
      now: FIXTURE_NOW,
    });
    expect(zero.ok).toBe(false);
    const early = draftPurchaseOrder({
      id: fixtureId(),
      organizationId: FIXTURE_ORG,
      content: { ...content(), expectedAt: new Date(FIXTURE_NOW.getTime() - 1) },
      now: FIXTURE_NOW,
    });
    expect(early.ok).toBe(false);
  });

  it('can be revised only while it is a draft', () => {
    const order = sentOrder();
    const revised = revisePurchaseOrder(order, content([line(LINE_A, 3, 1)]), FIXTURE_NOW);
    expect(!revised.ok && revised.error.code).toBe('PURCHASING_PO_NOT_EDITABLE');
  });

  it('moves to partially received and then received, never over the ordered quantity', () => {
    const order = sentOrder();
    const part = receiveAgainstOrder(order, [{ lineId: LINE_A, quantity: qty(6) }], FIXTURE_NOW);
    expect(part.ok && part.value.status).toBe('partially_received');
    if (!part.ok) return;
    const firstLine = part.value.lines[0];
    expect(firstLine && openQuantity(firstLine).toDecimalString()).toBe('4');
    const over = receiveAgainstOrder(
      part.value,
      [{ lineId: LINE_A, quantity: qty(5) }],
      FIXTURE_NOW,
    );
    expect(!over.ok && over.error.code).toBe('PURCHASING_OVER_RECEIPT');
    const rest = receiveAgainstOrder(
      part.value,
      [
        { lineId: LINE_A, quantity: qty(2) },
        { lineId: LINE_A, quantity: qty(2) },
        { lineId: LINE_B, quantity: qty(4) },
      ],
      FIXTURE_NOW,
    );
    expect(rest.ok && rest.value.status).toBe('received');
  });

  it('refuses receipts against drafts, unknown lines and other units', () => {
    const draft = draftPurchaseOrder({
      id: fixtureId(),
      organizationId: FIXTURE_ORG,
      content: content(),
      now: FIXTURE_NOW,
    });
    if (!draft.ok) throw new Error('draft');
    const early = receiveAgainstOrder(
      draft.value,
      [{ lineId: LINE_A, quantity: qty(1) }],
      FIXTURE_NOW,
    );
    expect(!early.ok && early.error.code).toBe('PURCHASING_PO_NOT_RECEIVABLE');
    const order = sentOrder();
    const unknown = receiveAgainstOrder(
      order,
      [{ lineId: fixtureId(), quantity: qty(1) }],
      FIXTURE_NOW,
    );
    expect(!unknown.ok && unknown.error.code).toBe('PURCHASING_LINE_NOT_FOUND');
    const kg = receiveAgainstOrder(
      order,
      [{ lineId: LINE_A, quantity: qty(1, 'kg') }],
      FIXTURE_NOW,
    );
    expect(!kg.ok && kg.error.code).toBe('VALIDATION_FAILED');
  });

  it('cancels only before receipts and closes a partly received order', () => {
    const order = sentOrder();
    const cancelled = cancelPurchaseOrder(order, '  vendor out of stock ', FIXTURE_NOW);
    expect(cancelled.ok && cancelled.value).toMatchObject({
      status: 'cancelled',
      cancelReason: 'vendor out of stock',
    });
    const part = receiveAgainstOrder(order, [{ lineId: LINE_B, quantity: qty(1) }], FIXTURE_NOW);
    if (!part.ok) throw new Error('part');
    expect(cancelPurchaseOrder(part.value, 'late', FIXTURE_NOW).ok).toBe(false);
    const closed = closePurchaseOrder(part.value, FIXTURE_NOW);
    expect(closed.ok && closed.value.status).toBe('closed');
    expect(closePurchaseOrder(order, FIXTURE_NOW).ok).toBe(false);
  });
});

describe('goods receipt', () => {
  const draftLine = (
    purchaseOrderLineId: PurchaseOrderLineId | null,
    quantity: number,
    variant = 1,
  ): ReceiptLineDraft => ({
    id: fixtureId<'GoodsReceiptLineId'>(),
    purchaseOrderLineId,
    productId: asId<'ProductId'>('20000000-0000-4000-8000-000000000001'),
    variantId: asId<'VariantId'>(`20000000-0000-4000-8000-00000000000${variant}`),
    description: 'Item',
    hsnSac: null,
    quantity: qty(quantity),
    unitCost: inr('12.50'),
    batch: null,
  });

  const receipt = (lines: ReceiptLineDraft[], purchaseOrderId: string | null = null) =>
    buildGoodsReceipt({
      id: fixtureId(),
      organizationId: FIXTURE_ORG,
      vendorId: VENDOR,
      purchaseOrderId: purchaseOrderId === null ? null : asId(purchaseOrderId),
      locationId: asId('30000000-0000-4000-8000-000000000001'),
      receivedAt: FIXTURE_NOW,
      vendorReference: 'DC-77',
      notes: null,
      currency: 'INR',
      lines,
      now: FIXTURE_NOW,
    });

  it('values every line at unit cost times quantity and totals them', () => {
    const built = receipt([
      draftLine(null, 3),
      { ...draftLine(null, 0.5), quantity: qty('0.333', 'kg') },
    ]);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.value.lines.map((l) => l.value.amount)).toEqual([3750n, 416n]);
    expect(built.value.totalValue.amount).toBe(4166n);
    expect(built.value.lines.map((l) => l.lineNo)).toEqual([1, 2]);
    const first = built.value.lines[0];
    expect(first && unbilledQuantity(first).toDecimalString()).toBe('3');
  });

  it('validates quantities, costs, currency and batches', () => {
    expect(receipt([]).ok).toBe(false);
    expect(receipt([{ ...draftLine(null, 1), quantity: qty(0) }]).ok).toBe(false);
    expect(receipt([{ ...draftLine(null, 1), unitCost: inr(-1) }]).ok).toBe(false);
    const usd = receipt([{ ...draftLine(null, 1), unitCost: Money.of(100, 'USD') }]);
    expect(!usd.ok && usd.error.code).toBe('PURCHASING_CURRENCY_MISMATCH');
    const badBatch = receipt([
      {
        ...draftLine(null, 1),
        batch: {
          batchNumber: 'B1',
          expiryDate: isoDate('2026-01-01'),
          manufacturedDate: isoDate('2026-02-01'),
        },
      },
    ]);
    expect(badBatch.ok).toBe(false);
    const blank = receipt([
      {
        ...draftLine(null, 1),
        batch: { batchNumber: ' ', expiryDate: null, manufacturedDate: null },
      },
    ]);
    expect(blank.ok).toBe(false);
  });

  it('matches a receipt to the lines of its order and refuses foreign references', () => {
    const order = sentOrder();
    const matched = receipt([draftLine(LINE_A, 2, 1), draftLine(null, 1, 9)], order.id);
    if (!matched.ok) throw new Error('receipt');
    expect(matchReceiptToOrder(matched.value, order)).toEqual({
      ok: true,
      value: [{ lineId: LINE_A, quantity: qty(2) }],
    });
    const wrongVariant = receipt([draftLine(LINE_A, 2, 2)], order.id);
    if (!wrongVariant.ok) throw new Error('receipt');
    expect(matchReceiptToOrder(wrongVariant.value, order).ok).toBe(false);
    expect(matchReceiptToOrder(matched.value, null).ok).toBe(false);
    const otherVendor = matchReceiptToOrder(matched.value, { ...order, vendorId: fixtureId() });
    expect(!otherVendor.ok && otherVendor.error.code).toBe('PURCHASING_VENDOR_MISMATCH');
  });
});
