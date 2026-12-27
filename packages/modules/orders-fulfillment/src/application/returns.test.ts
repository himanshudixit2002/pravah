import { PaymentCaptured } from '@pravah/events';
import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  FIXTURE_ORG,
  FIXTURE_STAFF,
  VARIANT_RICE,
  VARIANT_TEA,
  aStorefront,
} from '../domain/testing/fixtures';
import { type RecordingStockReservations } from '../infrastructure/in-memory/stock-reservations';
import { createOrdersTestKit, type OrdersTestKit } from '../infrastructure/test-kit';

function value<T>(result: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.value;
}

function code(result: { ok: boolean; error?: { code: string } }): string {
  return result.ok ? 'ok' : (result.error?.code ?? 'unknown');
}

async function delivered(kit: OrdersTestKit, options: { online?: boolean } = {}) {
  const uc = kit.module.useCases;
  const lines = [
    { variantId: VARIANT_TEA, quantity: '2', expectedUnitPrice: null },
    { variantId: VARIANT_RICE, quantity: '1.5', expectedUnitPrice: null },
  ];
  const order = value(
    await uc.placeOrder.execute(
      kit.checkout({
        lines,
        paymentMode: options.online === true ? 'pay_online' : 'pay_on_delivery',
      }),
      kit.shopper(),
    ),
  ).order;
  if (options.online === true) {
    await kit.bus.publish([
      PaymentCaptured.create(
        {
          organizationId: FIXTURE_ORG,
          paymentId: 'f0000000-0000-4000-8000-000000000001',
          provider: 'mock',
          providerPaymentId: 'pay_1',
          flow: 'business_collection',
          referenceType: 'order',
          referenceId: order.id,
          customerId: null,
          amount: order.total,
          fee: null,
          tax: null,
          method: 'upi',
          capturedAt: '2026-04-01T04:00:00.000Z',
        },
        {
          id: '90000000-0000-4000-8000-000000000001',
          occurredAt: new Date(),
          organizationId: FIXTURE_ORG,
        },
      ),
    ]);
  } else {
    value(await uc.confirmOrder.execute({ orderId: order.id }, kit.staff()));
  }
  value(await uc.packOrder.execute({ orderId: order.id }, kit.staff()));
  value(
    await uc.startDelivery.execute(
      { orderId: order.id, assigneeUserId: FIXTURE_STAFF },
      kit.staff(),
    ),
  );
  return value(
    await uc.markDelivered.execute({ orderId: order.id, paymentCollected: true }, kit.staff()),
  );
}

describe('returns', () => {
  it('requests, approves and completes a partial return of a cash order (offline refund, stock back)', async () => {
    const kit = createOrdersTestKit();
    const order = await delivered(kit);
    const tea = order.lines[0];
    if (tea === undefined) throw new Error('tea line missing');
    const requested = value(
      await kit.module.useCases.requestReturn.execute(
        {
          orderId: order.id,
          reason: 'One box was damaged',
          lines: [{ orderLineId: tea.id, quantity: '1' }],
        },
        kit.shopper(),
      ),
    );
    expect(requested).toMatchObject({ status: 'requested', refundAmount: { amount: '10500' } });
    expect(kit.bus.ofName('OrderReturnRequested')[0]?.payload).toMatchObject({
      returnId: requested.id,
    });
    expect(
      code(
        await kit.module.useCases.requestReturn.execute(
          { orderId: order.id, reason: 'again', lines: [{ orderLineId: tea.id, quantity: '1' }] },
          kit.shopper(),
        ),
      ),
    ).toBe('ORDER_RETURN_ALREADY_OPEN');
    expect(
      code(
        await kit.module.useCases.completeReturn.execute({ returnId: requested.id }, kit.staff()),
      ),
    ).toBe('INVALID_STATE_TRANSITION');
    const approved = value(
      await kit.module.useCases.approveReturn.execute(
        { returnId: requested.id, note: 'Bring it back' },
        kit.staff(),
      ),
    );
    expect(approved).toMatchObject({ status: 'approved', decisionNote: 'Bring it back' });
    expect(kit.bus.ofName('OrderReturnDecided')[0]?.payload.decision).toBe('approved');
    const completed = value(
      await kit.module.useCases.completeReturn.execute({ returnId: requested.id }, kit.staff()),
    );
    expect(completed).toMatchObject({
      status: 'completed',
      refundRoute: 'offline',
      refundId: null,
    });
    expect(completed.creditNoteId).not.toBeNull();
    const after = value(
      await kit.module.queries.getOrder.execute({ orderId: order.id }, kit.owner()),
    );
    expect(after).toMatchObject({
      status: 'returned',
      paymentStatus: 'partially_refunded',
      refunded: { amount: '10500' },
    });
    const stock = kit.module.fakes.reservations as RecordingStockReservations;
    expect(stock.returns.get(requested.id)).toHaveLength(1);
    expect(kit.bus.ofName('OrderStatusChanged').at(-1)?.payload.toStatus).toBe('returned');
  });

  it('refunds an online order through the gateway', async () => {
    const kit = createOrdersTestKit();
    kit.module.fakes.storefronts.set(aStorefront({ orderingMode: 'pay_online' }));
    kit.subscribe();
    const order = await delivered(kit, { online: true });
    const lines = order.lines.map((l) => ({ orderLineId: l.id, quantity: l.quantity }));
    const requested = value(
      await kit.module.useCases.requestReturn.execute(
        { orderId: order.id, reason: 'Wrong items', lines },
        kit.shopper(),
      ),
    );
    value(await kit.module.useCases.approveReturn.execute({ returnId: requested.id }, kit.staff()));
    const completed = value(
      await kit.module.useCases.completeReturn.execute({ returnId: requested.id }, kit.staff()),
    );
    expect(completed.refundRoute).toBe('gateway');
    expect(kit.module.fakes.refunds.requests.at(-1)).toMatchObject({
      idempotencyKey: `order-return:${requested.id}`,
    });
    // The delivery fee stays with the business; the goods are refunded in full.
    expect(completed.refundAmount.amount).toBe(
      String(Number(order.total.amount) - Number(order.deliveryFee.amount)),
    );
  });

  it('closes the window, rejects with a reason and keeps returns to the customer’s own orders', async () => {
    const kit = createOrdersTestKit();
    const order = await delivered(kit);
    const line = order.lines[0];
    if (line === undefined) throw new Error('line missing');
    const request = {
      orderId: order.id,
      reason: 'Late',
      lines: [{ orderLineId: line.id, quantity: '1' }],
    };
    const stranger = kit.shopper(asId<'UserId'>('cccccccc-0000-4000-8000-0000000000b2'));
    expect(code(await kit.module.useCases.requestReturn.execute(request, stranger))).toBe(
      'ORDER_NOT_FOUND',
    );
    const first = value(await kit.module.useCases.requestReturn.execute(request, kit.shopper()));
    const rejected = value(
      await kit.module.useCases.rejectReturn.execute(
        { returnId: first.id, note: 'Opened pack' },
        kit.staff(),
      ),
    );
    expect(rejected).toMatchObject({ status: 'rejected', decisionNote: 'Opened pack' });
    expect(
      code(await kit.module.useCases.approveReturn.execute({ returnId: first.id }, kit.staff())),
    ).toBe('INVALID_STATE_TRANSITION');
    const list = value(
      await kit.module.queries.listReturns.execute({ statuses: ['rejected'] }, kit.owner()),
    );
    expect(list.items.map((r) => r.id)).toEqual([first.id]);
    kit.clock.advanceDays(8);
    expect(code(await kit.module.useCases.requestReturn.execute(request, kit.shopper()))).toBe(
      'ORDER_RETURN_WINDOW_CLOSED',
    );
    const bad = { ...request, lines: [{ orderLineId: line.id, quantity: '50' }] };
    kit.clock.advanceDays(-8);
    expect(code(await kit.module.useCases.requestReturn.execute(bad, kit.shopper()))).toBe(
      'ORDER_RETURN_LINES_INVALID',
    );
  });
});
