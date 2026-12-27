import { describe, expect, it } from 'vitest';
import {
  FIXTURE_BRANCH,
  FIXTURE_ORG,
  VARIANT_RICE,
  VARIANT_SERVICE,
  VARIANT_TEA,
  aSettings,
  aSlotSettings,
  aStorefront,
} from '../domain/testing/fixtures';
import { createOrdersTestKit } from '../infrastructure/test-kit';

function value<T>(result: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.value;
}

function code(result: { ok: boolean; error?: { code: string } }): string {
  return result.ok ? 'ok' : (result.error?.code ?? 'unknown');
}

describe('PlaceOrder', () => {
  it('places a delivery order with a number, a customer, a branch and both events', async () => {
    const kit = createOrdersTestKit();
    const placed = value(
      await kit.module.useCases.placeOrder.execute(kit.checkout(), kit.shopper()),
    );
    expect(placed.replayed).toBe(false);
    expect(placed.awaitingOnlinePayment).toBe(false);
    expect(placed.order).toMatchObject({
      number: 'ORD/2026-27/0001',
      status: 'placed',
      branchId: FIXTURE_BRANCH,
      paymentMode: 'pay_on_delivery',
      paymentStatus: 'unpaid',
      total: { amount: '25000', currency: 'INR' },
      deliveryFee: { amount: '4000', currency: 'INR' },
      fulfilment: { method: 'own_delivery', assigneeUserId: null },
      returnWindowDays: 7,
      returnDeadline: null,
    });
    expect(kit.bus.published.map((e) => e.name)).toEqual(['OrderPlaced', 'OrderStatusChanged']);
    expect(kit.bus.ofName('OrderPlaced')[0]?.payload).toMatchObject({
      orderNumber: 'ORD/2026-27/0001',
      branchId: FIXTURE_BRANCH,
      customerId: placed.order.customerId,
    });
    const second = value(
      await kit.module.useCases.placeOrder.execute(kit.checkout(), kit.shopper()),
    );
    expect(second.order.number).toBe('ORD/2026-27/0002');
    expect(second.order.customerId).toBe(placed.order.customerId);
  });

  it('returns the first order for a retried idempotency key', async () => {
    const kit = createOrdersTestKit();
    const input = kit.checkout({ idempotencyKey: 'same-key-123' });
    const first = value(await kit.module.useCases.placeOrder.execute(input, kit.shopper()));
    const again = value(await kit.module.useCases.placeOrder.execute(input, kit.shopper()));
    expect(again.replayed).toBe(true);
    expect(again.order.id).toBe(first.order.id);
    expect(kit.bus.ofName('OrderPlaced')).toHaveLength(1);
  });

  it('waits for online payments and charges no fee for pickups', async () => {
    const kit = createOrdersTestKit();
    kit.module.fakes.storefronts.set(aStorefront({ orderingMode: 'pay_online' }));
    const placed = value(
      await kit.module.useCases.placeOrder.execute(
        kit.checkout({ fulfilment: 'pickup', paymentMode: 'pay_online', deliveryAddress: null }),
        kit.shopper(),
      ),
    );
    expect(placed.awaitingOnlinePayment).toBe(true);
    expect(placed.order).toMatchObject({
      deliveryFee: { amount: '0' },
      total: { amount: '21000' },
    });
    expect(placed.order.fulfilment.method).toBe('pickup');
  });

  it('refuses anonymous callers, invalid input and unknown storefronts', async () => {
    const kit = createOrdersTestKit();
    const uc = kit.module.useCases.placeOrder;
    expect(
      code(await uc.execute(kit.checkout(), kit.context({ organizationId: null, actorId: null }))),
    ).toBe('UNAUTHENTICATED');
    expect(code(await uc.execute(kit.checkout({ lines: [] }), kit.shopper()))).toBe(
      'VALIDATION_FAILED',
    );
    expect(code(await uc.execute(kit.checkout({ idempotencyKey: 'short' }), kit.shopper()))).toBe(
      'VALIDATION_FAILED',
    );
    expect(
      code(
        await uc.execute(
          kit.checkout({ organizationId: '99999999-9999-4999-8999-999999999999' }),
          kit.shopper(),
        ),
      ),
    ).toBe('ORDER_STOREFRONT_CLOSED');
  });

  it('refuses changed prices, sold-out items and addresses outside the area', async () => {
    const kit = createOrdersTestKit();
    const uc = kit.module.useCases.placeOrder;
    const stale = kit.checkout({
      lines: [
        {
          variantId: VARIANT_TEA,
          quantity: '2',
          expectedUnitPrice: { amount: '9000', currency: 'INR' },
        },
      ],
    });
    expect(code(await uc.execute(stale, kit.shopper()))).toBe('ORDER_PRICE_CHANGED');
    kit.module.fakes.stock.setInStock(FIXTURE_ORG, VARIANT_TEA, false);
    expect(code(await uc.execute(kit.checkout(), kit.shopper()))).toBe('ORDER_OUT_OF_STOCK');
    kit.module.fakes.stock.setInStock(FIXTURE_ORG, VARIANT_TEA, true);
    const far = kit.checkout({
      deliveryAddress: {
        name: 'A',
        phone: '9876543210',
        line1: 'x',
        city: 'Delhi',
        pincode: '110001',
      },
    });
    expect(code(await uc.execute(far, kit.shopper()))).toBe('ORDER_OUTSIDE_SERVICE_AREA');
    const branch = kit.checkout({ branchId: '99999999-9999-4999-8999-999999999999' });
    expect(code(await uc.execute(branch, kit.shopper()))).toBe('ORDER_BRANCH_NOT_FOUND');
  });

  it('books slots up to their capacity', async () => {
    const kit = createOrdersTestKit();
    kit.module.fakes.store.settings.set(
      FIXTURE_ORG,
      aSettings({ slots: aSlotSettings({ capacity: 1 }), version: 1 }),
    );
    const slot = { date: '2026-04-02', start: '10:00', end: '11:00' };
    const uc = kit.module.useCases.placeOrder;
    expect(code(await uc.execute(kit.checkout({ deliverySlot: slot }), kit.shopper()))).toBe('ok');
    expect(code(await uc.execute(kit.checkout({ deliverySlot: slot }), kit.shopper()))).toBe(
      'ORDER_SLOT_FULL',
    );
    const slots = value(
      await kit.module.queries.listDeliverySlots.execute(
        { organizationId: FIXTURE_ORG },
        kit.shopper(),
      ),
    );
    expect(slots.enabled).toBe(true);
    expect(slots.slots.some((s) => s.date === slot.date && s.start === slot.start)).toBe(false);
    expect(slots.slots[0]).toMatchObject({ date: '2026-04-01', start: '11:00', remaining: 1 });
  });
});

describe('QuoteCart and CheckServiceArea', () => {
  it('quotes an orderable cart', async () => {
    const kit = createOrdersTestKit();
    const quote = value(
      await kit.module.queries.quoteCart.execute(
        {
          ...kit.checkout(),
          lines: [
            { variantId: VARIANT_RICE, quantity: '10', expectedUnitPrice: null },
            { variantId: VARIANT_SERVICE, quantity: '1', expectedUnitPrice: null },
          ],
        },
        kit.shopper(),
      ),
    );
    expect(quote.orderable).toBe(true);
    expect(quote.issue).toBeNull();
    expect(quote.discount.amount).toBe('5000');
    expect(quote.total.amount).toBe(String(75_000 + 5_900 + 4_000));
  });

  it('prices a blocked cart at current prices with the blocking issue', async () => {
    const kit = createOrdersTestKit();
    const quote = value(
      await kit.module.queries.quoteCart.execute(
        {
          ...kit.checkout(),
          lines: [
            {
              variantId: VARIANT_TEA,
              quantity: '1',
              expectedUnitPrice: { amount: '9000', currency: 'INR' },
            },
          ],
        },
        kit.shopper(),
      ),
    );
    expect(quote.orderable).toBe(false);
    expect(quote.issue?.code).toBe('ORDER_PRICE_CHANGED');
    expect(quote.lines[0]?.unitPrice.amount).toBe('10000');
    expect(quote.total.amount).toBe(String(10_500 + 4_000));
  });

  it('tells a customer whether a PIN code is served', async () => {
    const kit = createOrdersTestKit();
    const check = kit.module.queries.checkServiceArea;
    expect(
      value(
        await check.execute(
          { organizationId: FIXTURE_ORG, pincode: '400001', city: 'Mumbai' },
          kit.shopper(),
        ),
      ),
    ).toEqual({
      served: true,
      matchedBy: 'pincode',
      reason: null,
    });
    expect(
      value(
        await check.execute(
          { organizationId: FIXTURE_ORG, pincode: '560001', city: 'Bengaluru' },
          kit.shopper(),
        ),
      ),
    ).toEqual({
      served: false,
      matchedBy: null,
      reason: 'not_listed',
    });
  });
});
