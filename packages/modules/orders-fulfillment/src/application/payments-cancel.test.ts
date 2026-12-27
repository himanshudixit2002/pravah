import { PaymentCaptured, PaymentFailed, PaymentRefunded } from '@pravah/events';
import { asId, defineError } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { FIXTURE_ORG, aStorefront } from '../domain/testing/fixtures';
import { type RecordingStockReservations } from '../infrastructure/in-memory/stock-reservations';
import { createOrdersTestKit, type OrdersTestKit } from '../infrastructure/test-kit';

function value<T>(result: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.value;
}

function code(result: { ok: boolean; error?: { code: string } }): string {
  return result.ok ? 'ok' : (result.error?.code ?? 'unknown');
}

const PAYMENT = 'f0000000-0000-4000-8000-000000000001';
const reservations = (kit: OrdersTestKit) =>
  kit.module.fakes.reservations as RecordingStockReservations;

function onlineKit(): OrdersTestKit {
  const kit = createOrdersTestKit();
  kit.module.fakes.storefronts.set(aStorefront({ orderingMode: 'pay_online' }));
  kit.subscribe();
  return kit;
}

async function onlineOrder(kit: OrdersTestKit) {
  return value(
    await kit.module.useCases.placeOrder.execute(
      kit.checkout({ paymentMode: 'pay_online' }),
      kit.shopper(),
    ),
  ).order;
}

function captured(
  orderId: string,
  amount = '25000',
  paymentId = PAYMENT,
  id = '90000000-0000-4000-8000-000000000001',
) {
  return PaymentCaptured.create(
    {
      organizationId: FIXTURE_ORG,
      paymentId,
      provider: 'mock',
      providerPaymentId: 'pay_1',
      flow: 'business_collection',
      referenceType: 'order',
      referenceId: orderId,
      customerId: null,
      amount: { amount, currency: 'INR' },
      fee: null,
      tax: null,
      method: 'upi',
      capturedAt: '2026-04-01T04:00:00.000Z',
    },
    { id, occurredAt: new Date('2026-04-01T04:00:00Z'), organizationId: FIXTURE_ORG },
  );
}

describe('online payments', () => {
  it('confirms, reserves and invoices an order when its payment is captured (once)', async () => {
    const kit = onlineKit();
    const order = await onlineOrder(kit);
    await kit.bus.publish([captured(order.id)]);
    const after = value(
      await kit.module.queries.getOrder.execute({ orderId: order.id }, kit.owner()),
    );
    expect(after).toMatchObject({ status: 'confirmed', paymentStatus: 'paid', paymentId: PAYMENT });
    expect(after.invoiceId).not.toBeNull();
    expect(kit.module.fakes.invoicing.invoices.get(order.id)?.issuedStock).toBe(true);
    // The invoice took the stock, so the order's reservation was released.
    expect(reservations(kit).stateOf(order.id)).toBe('released');
    await kit.bus.publish([
      captured(order.id, '25000', PAYMENT, '90000000-0000-4000-8000-000000000002'),
    ]);
    const again = value(
      await kit.module.queries.getOrder.execute({ orderId: order.id }, kit.owner()),
    );
    expect(again.version).toBe(after.version);
    expect(kit.bus.reports.every((r) => r.allSucceeded)).toBe(true);
  });

  it('notes a payment of the wrong amount and refunds one that arrives after cancellation', async () => {
    const kit = onlineKit();
    const order = await onlineOrder(kit);
    await kit.bus.publish([captured(order.id, '100')]);
    const odd = value(
      await kit.module.queries.getOrder.execute({ orderId: order.id }, kit.owner()),
    );
    expect(odd).toMatchObject({ status: 'placed', paymentStatus: 'unpaid' });
    value(
      await kit.module.useCases.cancelOrder.execute(
        { orderId: order.id, reason: 'Changed my mind' },
        kit.shopper(),
      ),
    );
    await kit.bus.publish([
      captured(order.id, '25000', PAYMENT, '90000000-0000-4000-8000-000000000003'),
    ]);
    const late = value(
      await kit.module.queries.getOrder.execute({ orderId: order.id }, kit.owner()),
    );
    expect(late).toMatchObject({ status: 'cancelled', paymentStatus: 'paid' });
    expect(kit.module.fakes.refunds.requests.map((r) => r.idempotencyKey)).toEqual([
      `order-late-payment:${PAYMENT}`,
    ]);
  });

  it('records failures and refunds, counting each refund once', async () => {
    const kit = onlineKit();
    const order = await onlineOrder(kit);
    await kit.bus.publish([
      PaymentFailed.create(
        {
          organizationId: FIXTURE_ORG,
          paymentId: PAYMENT,
          flow: 'business_collection',
          referenceType: 'order',
          referenceId: order.id,
          reason: 'Card declined',
          failedAt: '2026-04-01T04:00:00.000Z',
        },
        {
          id: '90000000-0000-4000-8000-0000000000f1',
          occurredAt: new Date(),
          organizationId: FIXTURE_ORG,
        },
      ),
    ]);
    const track = value(
      await kit.module.queries.trackOrder.execute({ orderId: order.id }, kit.shopper()),
    );
    expect(track.timeline.at(-1)).toMatchObject({
      kind: 'payment',
      note: 'Payment failed: Card declined',
    });
    await kit.bus.publish([captured(order.id)]);
    const refund = (id: string, amount: string) =>
      PaymentRefunded.create(
        {
          organizationId: FIXTURE_ORG,
          paymentId: PAYMENT,
          refundId: 'f3000000-0000-4000-8000-000000000001',
          providerRefundId: null,
          flow: 'business_collection',
          referenceType: 'order',
          referenceId: order.id,
          customerId: null,
          amount: { amount, currency: 'INR' },
          isPartial: true,
          reason: 'goodwill',
          refundedAt: '2026-04-02T04:00:00.000Z',
        },
        { id, occurredAt: new Date(), organizationId: FIXTURE_ORG },
      );
    await kit.bus.publish([refund('90000000-0000-4000-8000-0000000000e1', '5000')]);
    await kit.bus.publish([refund('90000000-0000-4000-8000-0000000000e2', '5000')]);
    const after = value(
      await kit.module.queries.getOrder.execute({ orderId: order.id }, kit.owner()),
    );
    expect(after).toMatchObject({
      paymentStatus: 'partially_refunded',
      refunded: { amount: '5000' },
    });
  });

  it('ignores payments for other references', async () => {
    const kit = onlineKit();
    const order = await onlineOrder(kit);
    const invoicePayment = PaymentCaptured.create(
      { ...captured(order.id).payload, referenceType: 'invoice' },
      {
        id: '90000000-0000-4000-8000-0000000000a1',
        occurredAt: new Date(),
        organizationId: FIXTURE_ORG,
      },
    );
    await kit.bus.publish([invoicePayment]);
    const after = value(
      await kit.module.queries.getOrder.execute({ orderId: order.id }, kit.owner()),
    );
    expect(after.status).toBe('placed');
  });
});

describe('CancelOrder', () => {
  it('lets the customer cancel until packed and leaves the stock release to inventory', async () => {
    const kit = createOrdersTestKit();
    const order = value(
      await kit.module.useCases.placeOrder.execute(kit.checkout(), kit.shopper()),
    ).order;
    value(await kit.module.useCases.confirmOrder.execute({ orderId: order.id }, kit.staff()));
    const cancelled = value(
      await kit.module.useCases.cancelOrder.execute(
        { orderId: order.id, reason: 'Too late' },
        kit.shopper(),
      ),
    );
    expect(cancelled).toMatchObject({
      status: 'cancelled',
      cancelledBy: 'customer',
      cancelReason: 'Too late',
    });
    expect(reservations(kit).stateOf(order.id)).toBe('active');
    const other = kit.shopper(asId<'UserId'>('cccccccc-0000-4000-8000-0000000000b2'));
    const second = value(
      await kit.module.useCases.placeOrder.execute(kit.checkout(), kit.shopper()),
    ).order;
    expect(
      code(
        await kit.module.useCases.cancelOrder.execute({ orderId: second.id, reason: 'x' }, other),
      ),
    ).toBe('ORDER_NOT_FOUND');
  });

  it('refuses a customer cancel after packing but lets the business cancel and release stock', async () => {
    const kit = createOrdersTestKit();
    const uc = kit.module.useCases;
    const order = value(await uc.placeOrder.execute(kit.checkout(), kit.shopper())).order;
    value(await uc.confirmOrder.execute({ orderId: order.id }, kit.staff()));
    value(await uc.packOrder.execute({ orderId: order.id }, kit.staff()));
    expect(
      code(await uc.cancelOrder.execute({ orderId: order.id, reason: 'no' }, kit.shopper())),
    ).toBe('ORDER_CANCEL_NOT_ALLOWED');
    const cancelled = value(
      await uc.cancelOrder.execute({ orderId: order.id, reason: 'Out of stock' }, kit.staff()),
    );
    expect(cancelled.cancelledBy).toBe('business');
    expect(reservations(kit).stateOf(order.id)).toBe('released');
  });

  it('refunds a paid online order and credits its invoice when the business cancels it', async () => {
    const kit = onlineKit();
    const order = await onlineOrder(kit);
    await kit.bus.publish([captured(order.id)]);
    value(
      await kit.module.useCases.cancelOrder.execute(
        { orderId: order.id, reason: 'Cannot deliver' },
        kit.staff(),
      ),
    );
    expect(kit.module.fakes.refunds.requests).toMatchObject([
      { idempotencyKey: `order-cancel:${order.id}`, amount: { amount: 25_000n } },
    ]);
    expect(kit.module.fakes.invoicing.creditNotes.has(`cancel:${order.id}`)).toBe(true);
    const timeline = value(
      await kit.module.queries.getOrderTimeline.execute({ orderId: order.id }, kit.owner()),
    );
    expect(timeline.entries.map((e) => e.kind)).toContain('refund');
  });

  it('retries the follow-ups when sales or payments fail', async () => {
    const kit = onlineKit();
    const order = await onlineOrder(kit);
    await kit.bus.publish([captured(order.id)]);
    kit.module.fakes.invoicing.failNext(defineError('SALES_DOWN', 'down')());
    value(
      await kit.module.useCases.cancelOrder.execute(
        { orderId: order.id, reason: 'x' },
        kit.staff(),
      ),
    );
    expect(kit.bus.reports.at(-1)?.allSucceeded).toBe(false);
    expect(kit.module.fakes.refunds.requests).toHaveLength(0);
  });
});
