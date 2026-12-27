import { CustomerMerged, InvoiceIssued } from '@pravah/events';
import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { FIXTURE_BRANCH, FIXTURE_ORG, aStorefront } from '../domain/testing/fixtures';
import { createOrdersTestKit, type OrdersTestKit } from '../infrastructure/test-kit';

function value<T>(result: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.value;
}

function code(result: { ok: boolean; error?: { code: string } }): string {
  return result.ok ? 'ok' : (result.error?.code ?? 'unknown');
}

async function place(kit: OrdersTestKit, minutesLater = 0, shopper = kit.shopper()) {
  kit.clock.advance(minutesLater * 60_000);
  return value(await kit.module.useCases.placeOrder.execute(kit.checkout(), shopper)).order;
}

describe('order lists', () => {
  it('pages the business list newest first and filters by status, number and branch', async () => {
    const kit = createOrdersTestKit();
    const a = await place(kit);
    const b = await place(kit, 1);
    const c = await place(kit, 1);
    value(await kit.module.useCases.confirmOrder.execute({ orderId: b.id }, kit.staff()));
    const first = value(await kit.module.queries.listOrders.execute({ limit: 2 }, kit.owner()));
    expect(first.items.map((o) => o.id)).toEqual([c.id, b.id]);
    expect(first.nextCursor).not.toBeNull();
    const second = value(
      await kit.module.queries.listOrders.execute(
        { limit: 2, cursor: first.nextCursor },
        kit.owner(),
      ),
    );
    expect(second.items.map((o) => o.id)).toEqual([a.id]);
    expect(second.nextCursor).toBeNull();
    const confirmed = value(
      await kit.module.queries.listOrders.execute({ statuses: ['confirmed'] }, kit.owner()),
    );
    expect(confirmed.items.map((o) => o.id)).toEqual([b.id]);
    const byNumber = value(
      await kit.module.queries.listOrders.execute({ search: '0003' }, kit.owner()),
    );
    expect(byNumber.items.map((o) => o.number)).toEqual(['ORD/2026-27/0003']);
    const branch = value(
      await kit.module.queries.listOrders.execute(
        { branchId: FIXTURE_BRANCH },
        kit.staff([FIXTURE_BRANCH]),
      ),
    );
    expect(branch.items).toHaveLength(3);
    const outside = await kit.module.queries.listOrders.execute(
      { branchId: FIXTURE_BRANCH },
      kit.staff([asId('aaaaaaaa-0000-4000-8000-00000000b099')]),
    );
    expect(code(outside)).toBe('FORBIDDEN');
    expect(code(await kit.module.queries.listOrders.execute({}, kit.shopper()))).toBe('FORBIDDEN');
  });

  it('shows customers their own orders across businesses, with the business name', async () => {
    const kit = createOrdersTestKit();
    const mine = await place(kit);
    await place(kit, 1, kit.shopper(asId('cccccccc-0000-4000-8000-0000000000b2')));
    const page = value(await kit.module.queries.listMyOrders.execute({}, kit.shopper()));
    expect(page.items.map((o) => o.id)).toEqual([mine.id]);
    expect(page.items[0]).toMatchObject({ businessName: 'Chai Point', businessSlug: 'chai-point' });
    expect(page.items[0]?.fulfilment.assigneeUserId).toBeNull();
  });
});

describe('timeline and notes', () => {
  it('keeps internal notes from the customer', async () => {
    const kit = createOrdersTestKit();
    const order = await place(kit);
    value(
      await kit.module.useCases.addOrderNote.execute(
        { orderId: order.id, note: 'Check the address' },
        kit.staff(),
      ),
    );
    const shared = value(
      await kit.module.useCases.addOrderNote.execute(
        { orderId: order.id, note: 'Packing now', visibleToCustomer: true },
        kit.staff(),
      ),
    );
    expect(shared).toMatchObject({
      kind: 'note',
      visibility: 'customer',
      fromStatus: 'placed',
      toStatus: 'placed',
    });
    const business = value(
      await kit.module.queries.getOrderTimeline.execute({ orderId: order.id }, kit.owner()),
    );
    expect(business.entries.map((e) => e.note)).toEqual([null, 'Check the address', 'Packing now']);
    const customer = value(
      await kit.module.queries.getOrderTimeline.execute({ orderId: order.id }, kit.shopper()),
    );
    expect(customer.entries.map((e) => e.note)).toEqual([null, 'Packing now']);
    const tracking = value(
      await kit.module.queries.trackOrder.execute({ orderId: order.id }, kit.shopper()),
    );
    expect(tracking.timeline).toHaveLength(2);
    expect(tracking.returns).toEqual([]);
    expect(
      code(
        await kit.module.useCases.addOrderNote.execute(
          { orderId: order.id, note: 'x' },
          kit.shopper(),
        ),
      ),
    ).toBe('FORBIDDEN');
  });
});

describe('order settings', () => {
  it('saves a patch under optimistic concurrency and validates it', async () => {
    const kit = createOrdersTestKit();
    const initial = value(await kit.module.queries.getOrderSettings.execute(kit.owner()));
    expect(initial).toMatchObject({ version: 0, returnWindowDays: 7, deliveryOtp: true });
    const saved = value(
      await kit.module.useCases.updateOrderSettings.execute(
        { expectedVersion: 0, returnWindowDays: 14, deliveryRadiusKm: 5 },
        kit.owner(),
      ),
    );
    expect(saved).toMatchObject({ version: 1, returnWindowDays: 14, deliveryRadiusKm: 5 });
    expect(
      code(
        await kit.module.useCases.updateOrderSettings.execute(
          { expectedVersion: 0, returnWindowDays: 3 },
          kit.owner(),
        ),
      ),
    ).toBe('CONFLICT');
    const badSlots = {
      enabled: true,
      required: false,
      slotMinutes: 60 as const,
      leadMinutes: 0,
      daysAhead: 2,
      capacity: null,
      weekly: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] },
    };
    expect(
      code(
        await kit.module.useCases.updateOrderSettings.execute(
          { expectedVersion: 1, slots: badSlots },
          kit.owner(),
        ),
      ),
    ).toBe('ORDER_SETTINGS_INVALID');
    expect(
      code(
        await kit.module.useCases.updateOrderSettings.execute({ expectedVersion: 1 }, kit.staff()),
      ),
    ).toBe('FORBIDDEN');
    const order = await place(kit);
    expect(order.returnWindowDays).toBe(14);
  });
});

describe('handlers and jobs', () => {
  it('links an invoice sales raised for an order', async () => {
    const kit = createOrdersTestKit();
    kit.subscribe();
    const order = await place(kit);
    const invoiceId = 'f2000000-0000-4000-8000-0000000000aa';
    kit.module.fakes.invoicing.registerInvoice(asId(order.id), asId(invoiceId));
    await kit.bus.publish([
      InvoiceIssued.create(
        {
          organizationId: FIXTURE_ORG,
          branchId: null,
          invoiceId,
          invoiceNumber: 'INV/2026-27/0001',
          customerId: null,
          issuedAt: '2026-04-01T05:00:00.000Z',
          dueAt: null,
          placeOfSupplyStateCode: '27',
          reverseCharge: false,
          currency: 'INR',
          subtotal: { amount: '20000', currency: 'INR' },
          discountTotal: { amount: '0', currency: 'INR' },
          taxTotal: { amount: '1000', currency: 'INR' },
          roundOff: { amount: '0', currency: 'INR' },
          grandTotal: { amount: '21000', currency: 'INR' },
          taxBreakup: [],
          lines: [],
          fingerprint: 'fp',
        },
        {
          id: '90000000-0000-4000-8000-0000000000c1',
          occurredAt: new Date(),
          organizationId: FIXTURE_ORG,
        },
      ),
    ]);
    const after = value(
      await kit.module.queries.getOrder.execute({ orderId: order.id }, kit.owner()),
    );
    expect(after.invoiceId).toBe(invoiceId);
  });

  it('moves a merged customer’s orders to the survivor', async () => {
    const kit = createOrdersTestKit();
    kit.subscribe();
    const order = await place(kit);
    const survivor = 'cccccccc-0000-4000-8000-00000000000f';
    await kit.bus.publish([
      CustomerMerged.create(
        {
          organizationId: FIXTURE_ORG,
          survivorCustomerId: survivor,
          mergedCustomerIds: [order.customerId],
        },
        {
          id: '90000000-0000-4000-8000-0000000000d1',
          occurredAt: new Date(),
          organizationId: FIXTURE_ORG,
        },
      ),
    ]);
    const after = value(
      await kit.module.queries.getOrder.execute({ orderId: order.id }, kit.owner()),
    );
    expect(after.customerId).toBe(survivor);
    const next = await place(kit);
    expect(next.customerId).toBe(survivor);
  });

  it('cancels online orders left unpaid past the business limit', async () => {
    const kit = createOrdersTestKit();
    kit.module.fakes.storefronts.set(aStorefront({ orderingMode: 'pay_online' }));
    value(
      await kit.module.useCases.updateOrderSettings.execute(
        { expectedVersion: 0, autoCancelUnpaidMinutes: 30 },
        kit.owner(),
      ),
    );
    const stale = value(
      await kit.module.useCases.placeOrder.execute(
        kit.checkout({ paymentMode: 'pay_online' }),
        kit.shopper(),
      ),
    ).order;
    kit.clock.advance(20 * 60_000);
    const fresh = value(
      await kit.module.useCases.placeOrder.execute(
        kit.checkout({ paymentMode: 'pay_online' }),
        kit.shopper(),
      ),
    ).order;
    kit.clock.advance(15 * 60_000);
    const outcome = value(await kit.module.jobs.cancelStaleUnpaidOrders.execute());
    expect(outcome).toEqual({ cancelled: 1, failed: 0 });
    const a = value(await kit.module.queries.getOrder.execute({ orderId: stale.id }, kit.owner()));
    const b = value(await kit.module.queries.getOrder.execute({ orderId: fresh.id }, kit.owner()));
    expect([a.status, a.cancelledBy, b.status]).toEqual(['cancelled', 'system', 'placed']);
  });
});
