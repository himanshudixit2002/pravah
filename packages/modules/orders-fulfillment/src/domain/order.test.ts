import { Money, asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { Order } from './order';
import { stockEffectOf } from './stock-effects';
import {
  FIXTURE_CUSTOMER,
  FIXTURE_NOW,
  FIXTURE_ORDER_ID,
  FIXTURE_STAFF,
  aDraft,
  aPlacedOrder,
  aStorefront,
  fixtureIds,
} from './testing/fixtures';
import { SYSTEM_ACTOR, type Actor } from './timeline';

const BUSINESS: Actor = { kind: 'business', userId: FIXTURE_STAFF };
const CUSTOMER: Actor = {
  kind: 'customer',
  userId: asId<'UserId'>('cccccccc-0000-4000-8000-0000000000a1'),
};
const at = (minutes: number) => new Date(FIXTURE_NOW.getTime() + minutes * 60_000);
const PAYMENT = asId<'PaymentId'>('f0000000-0000-4000-8000-000000000001');
const COURIER = { courierName: 'Delhivery', trackingNumber: 'DL-1', trackingUrl: null };
const ONLINE = { storefront: aStorefront({ orderingMode: 'pay_online' }) };

function ok<T>(result: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

describe('Order.place', () => {
  it('records OrderPlaced and OrderStatusChanged(null → placed)', () => {
    const draft = aDraft();
    const ids = fixtureIds('e2000000-0000-4000-8000-');
    const order = Order.place(draft, {
      id: FIXTURE_ORDER_ID,
      number: 'ORD/2026-27/0007',
      customerId: FIXTURE_CUSTOMER,
      lineIds: draft.lines.map(() => ids.next()),
      placedAt: FIXTURE_NOW,
    });
    expect(order.status).toBe('placed');
    expect(order.props.lines[0]?.lineNo).toBe(1);
    const events = order.pullEvents();
    expect(events.map((e) => e.name)).toEqual(['OrderPlaced', 'OrderStatusChanged']);
    expect(events[0]?.payload).toMatchObject({
      orderNumber: 'ORD/2026-27/0007',
      fulfilmentMethod: 'own_delivery',
      paymentMode: 'pay_on_delivery',
      total: { amount: '25000', currency: 'INR' },
      lines: [{ quantity: { scaled: '2000', unit: 'pcs' }, unitPrice: { amount: '10000' } }],
    });
    expect(events[1]?.payload).toMatchObject({ fromStatus: null, toStatus: 'placed' });
    expect(order.pullEvents()).toEqual([]);
  });

  it('refuses a mismatched line id list (programmer error)', () => {
    const draft = aDraft();
    expect(() =>
      Order.place(draft, {
        id: FIXTURE_ORDER_ID,
        number: 'N',
        customerId: FIXTURE_CUSTOMER,
        lineIds: [],
        placedAt: FIXTURE_NOW,
      }),
    ).toThrow(RangeError);
  });
});

describe('own-staff delivery lifecycle', () => {
  it('walks placed → confirmed → packed → out_for_delivery → delivered with timestamps', () => {
    const order = aPlacedOrder();
    expect(ok(order.confirm(BUSINESS, at(1))).to).toBe('confirmed');
    expect(ok(order.pack(BUSINESS, at(2))).to).toBe('packed');
    const out = ok(order.startDelivery(FIXTURE_STAFF, BUSINESS, at(3)));
    expect(out).toMatchObject({ to: 'out_for_delivery', assigneeUserId: FIXTURE_STAFF });
    expect(order.props.fulfilment).toMatchObject({
      method: 'own_delivery',
      assigneeUserId: FIXTURE_STAFF,
    });
    const delivered = ok(
      order.deliver(BUSINESS, at(4), { paymentCollected: true, requireProof: false }),
    );
    expect(delivered.paymentCollected).toBe(true);
    expect(order.props.paymentStatus).toBe('paid');
    expect(order.props.timestamps).toMatchObject({
      confirmedAt: at(1),
      packedAt: at(2),
      outForDeliveryAt: at(3),
      deliveredAt: at(4),
    });
    const events = order.pullEvents();
    expect(events.map((e) => (e.payload as { toStatus: string }).toStatus)).toEqual([
      'confirmed',
      'packed',
      'out_for_delivery',
      'delivered',
    ]);
  });

  it('needs an assignee to send own staff and proof when the business requires it', () => {
    const order = aPlacedOrder();
    ok(order.confirm(BUSINESS, at(1)));
    ok(order.pack(BUSINESS, at(2)));
    expect(order.startDelivery(null, BUSINESS, at(3)).ok).toBe(false);
    ok(order.startDelivery(FIXTURE_STAFF, BUSINESS, at(3)));
    const refused = order.deliver(BUSINESS, at(4), { paymentCollected: false, requireProof: true });
    expect(refused.ok || refused.error.code).toBe('ORDER_PROOF_REQUIRED');
    ok(
      order.captureProof({
        type: 'photo',
        fileId: asId<'FileId'>('f1000000-0000-4000-8000-000000000001'),
        capturedAt: at(4),
        capturedBy: FIXTURE_STAFF,
      }),
    );
    expect(order.pullEvents().map((e) => e.name)).toContain('DeliveryProofCaptured');
    expect(order.deliver(BUSINESS, at(5), { paymentCollected: false, requireProof: true }).ok).toBe(
      true,
    );
    expect(order.props.paymentStatus).toBe('unpaid');
  });
});

describe('courier and pickup', () => {
  it('ships with tracking, then the last mile, then delivered', () => {
    const order = aPlacedOrder();
    ok(order.confirm(BUSINESS, at(1)));
    ok(order.pack(BUSINESS, at(2)));
    ok(order.ship(COURIER, BUSINESS, at(3)));
    expect(order.props.fulfilment).toMatchObject({
      method: 'courier',
      trackingNumber: 'DL-1',
      dispatchedAt: at(3),
    });
    const events = order.pullEvents();
    expect(events.at(-1)?.payload).toMatchObject({ toStatus: 'shipped', trackingNumber: 'DL-1' });
    ok(order.startDelivery(FIXTURE_STAFF, BUSINESS, at(4)));
    expect(order.props.fulfilment.assigneeUserId).toBeNull();
    ok(order.deliver(BUSINESS, at(5), { paymentCollected: false, requireProof: true }));
  });

  it('hands a pickup over from packed', () => {
    const order = aPlacedOrder(
      { choice: 'pickup', paymentMode: 'pay_at_store', address: null },
      { serviceArea: null },
    );
    ok(order.confirm(BUSINESS, at(1)));
    ok(order.pack(BUSINESS, at(2)));
    expect(order.ship(COURIER, BUSINESS, at(3)).ok).toBe(false);
    expect(
      ok(order.deliver(BUSINESS, at(3), { paymentCollected: true, requireProof: true })).to,
    ).toBe('delivered');
  });
});

describe('cancel, payments and invoices', () => {
  it('records who cancelled and why', () => {
    const order = aPlacedOrder();
    ok(order.confirm(BUSINESS, at(1)));
    const change = ok(order.cancel(CUSTOMER, 'Ordered by mistake', at(2)));
    expect(change).toMatchObject({ to: 'cancelled', cancelReason: 'Ordered by mistake' });
    expect(order.props).toMatchObject({
      cancelledBy: 'customer',
      cancelReason: 'Ordered by mistake',
    });
    expect(order.cancel(BUSINESS, 'again', at(3)).ok).toBe(false);
  });

  it('confirms an online order with its payment and keeps state on failure', () => {
    const order = aPlacedOrder({ paymentMode: 'pay_online' }, ONLINE);
    const refused = order.confirm(BUSINESS, at(1));
    expect(refused.ok || refused.error.code).toBe('ORDER_AWAITING_PAYMENT');
    const change = ok(
      order.confirmWithPayment(
        { paymentId: PAYMENT, amount: order.props.totals.total, capturedAt: at(2) },
        SYSTEM_ACTOR,
      ),
    );
    expect(change.payment?.paymentId).toBe(PAYMENT);
    expect(order.props).toMatchObject({
      status: 'confirmed',
      paymentStatus: 'paid',
      paymentId: PAYMENT,
    });

    const cancelled = aPlacedOrder({ paymentMode: 'pay_online' }, ONLINE);
    ok(cancelled.cancel(CUSTOMER, 'changed my mind', at(1)));
    expect(
      cancelled.confirmWithPayment(
        { paymentId: PAYMENT, amount: cancelled.props.totals.total, capturedAt: at(2) },
        SYSTEM_ACTOR,
      ).ok,
    ).toBe(false);
    expect(cancelled.props.paymentStatus).toBe('unpaid');
  });

  it('records payments once and refunds up to the total', () => {
    const order = aPlacedOrder({ paymentMode: 'pay_online' }, ONLINE);
    expect(order.recordRefund(Money.of(100, 'INR')).ok).toBe(false);
    const payment = { paymentId: PAYMENT, amount: order.props.totals.total, capturedAt: at(1) };
    expect(ok(order.recordPayment(payment))).toBe('recorded');
    expect(ok(order.recordPayment(payment))).toBe('unchanged');
    const other = order.recordPayment({
      ...payment,
      paymentId: asId<'PaymentId'>('f0000000-0000-4000-8000-000000000002'),
    });
    expect(other.ok || other.error.code).toBe('ORDER_ALREADY_PAID');
    ok(order.recordRefund(Money.of(5_000, 'INR')));
    expect(order.props.paymentStatus).toBe('partially_refunded');
    ok(order.recordRefund(order.props.totals.total.subtract(Money.of(5_000, 'INR'))));
    expect(order.props.paymentStatus).toBe('refunded');
  });

  it('links one invoice and remembers whether it issued the stock', () => {
    const order = aPlacedOrder();
    const invoice = asId<'InvoiceId'>('f2000000-0000-4000-8000-000000000001');
    expect(ok(order.linkInvoice(invoice, true))).toBe('linked');
    expect(ok(order.linkInvoice(invoice, true))).toBe('unchanged');
    expect(order.props.stockIssuedBy).toBe('invoice');
    const other = order.linkInvoice(
      asId<'InvoiceId'>('f2000000-0000-4000-8000-000000000002'),
      false,
    );
    expect(other.ok || other.error.code).toBe('ORDER_INVOICE_MISMATCH');
    const plain = aPlacedOrder();
    plain.markStockIssuedByOrder();
    ok(plain.linkInvoice(invoice, true));
    expect(plain.props.stockIssuedBy).toBe('order');
  });
});

describe('proof window and returns', () => {
  function delivered(): Order {
    const order = aPlacedOrder();
    ok(order.confirm(BUSINESS, at(1)));
    ok(order.pack(BUSINESS, at(2)));
    ok(order.startDelivery(FIXTURE_STAFF, BUSINESS, at(3)));
    ok(order.deliver(BUSINESS, at(4), { paymentCollected: true, requireProof: false }));
    return order;
  }

  it('takes proof only while the parcel is out and only once', () => {
    const order = aPlacedOrder();
    const early = order.checkProofWindow();
    expect(early.ok || early.error.code).toBe('ORDER_PROOF_NOT_ALLOWED');
    ok(order.confirm(BUSINESS, at(1)));
    ok(order.pack(BUSINESS, at(2)));
    ok(order.startDelivery(FIXTURE_STAFF, BUSINESS, at(3)));
    ok(order.issueOtp({ issuedAt: at(3), expiresAt: at(63), attempts: 0, maxAttempts: 5 }));
    expect(order.props.fulfilment.otp?.maxAttempts).toBe(5);
    ok(
      order.captureProof({
        type: 'otp',
        fileId: null,
        capturedAt: at(4),
        capturedBy: FIXTURE_STAFF,
      }),
    );
    const twice = order.captureProof({
      type: 'otp',
      fileId: null,
      capturedAt: at(5),
      capturedBy: null,
    });
    expect(twice.ok || twice.error.code).toBe('ORDER_PROOF_ALREADY_CAPTURED');
  });

  it('accepts returns inside the window only', () => {
    const order = delivered();
    expect(order.returnDeadline()).toEqual(new Date(at(4).getTime() + 7 * 86_400_000));
    expect(order.checkReturnable(at(60)).ok).toBe(true);
    const late = order.checkReturnable(new Date(at(4).getTime() + 7 * 86_400_000 + 1));
    expect(late.ok || late.error.code).toBe('ORDER_RETURN_WINDOW_CLOSED');
    const open = aPlacedOrder().checkReturnable(at(1));
    expect(open.ok || open.error.code).toBe('ORDER_RETURN_NOT_ALLOWED');
    ok(order.markReturned(BUSINESS, at(70), 'Return completed'));
    expect(order.props.timestamps.returnedAt).toEqual(at(70));
  });

  it('turns returns off with a zero-day window', () => {
    const order = aPlacedOrder({}, {});
    const zero = Order.rehydrate({
      ...order.props,
      returnWindowDays: 0,
      status: 'delivered',
      timestamps: { ...order.props.timestamps, deliveredAt: at(1) },
    });
    expect(zero.returnDeadline()).toBeNull();
    expect(zero.checkReturnable(at(2)).ok).toBe(false);
  });
});

describe('stock effects', () => {
  it('reserves on confirm, releases on cancel, issues on delivery unless invoiced', () => {
    expect(stockEffectOf({ to: 'confirmed' }, null)).toBe('reserve');
    expect(stockEffectOf({ to: 'confirmed' }, 'invoice')).toBeNull();
    expect(stockEffectOf({ to: 'cancelled' }, null)).toBe('release');
    expect(stockEffectOf({ to: 'delivered' }, null)).toBe('issue');
    expect(stockEffectOf({ to: 'delivered' }, 'invoice')).toBe('release');
    for (const to of ['placed', 'packed', 'shipped', 'out_for_delivery', 'returned'] as const) {
      expect(stockEffectOf({ to }, null)).toBeNull();
    }
  });
});
