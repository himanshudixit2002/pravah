import { Money, asId } from '@pravah/kernel';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { Order, type StatusChange } from '../../domain/order';
import { ReturnRequest } from '../../domain/return-request';
import {
  FIXTURE_ORG,
  FIXTURE_OTHER_ORG,
  FIXTURE_SHOPPER,
  FIXTURE_STAFF,
  VARIANT_TEA,
  aDraft,
  aPlacedOrder,
  aSettings,
} from '../../domain/testing/fixtures';
import { SYSTEM_ACTOR } from '../../domain/timeline';
import { MockDeliveryOtpSender } from '../mocks/delivery-otp-sender';
import { MockOrderInvoicing } from '../mocks/order-invoicing';
import { MockPaymentRefunds } from '../mocks/payment-refunds';
import { createSupabaseOrdersFulfillment } from '../supabase-factory';
import {
  asClientLike,
  mapSupabaseError,
  type OrdersClientLike,
  type PostgrestResponse,
} from './client';
import { SupabaseOrderRepository, placePayload, transitionMeta } from './order-repository';
import { SupabaseReturnRepository } from './return-repository';
import { SupabaseOrderSettingsRepository } from './settings-repository';
import {
  SupabaseInvoiceSourceLookup,
  SupabaseOrderCatalog,
  SupabaseStockAvailability,
  SupabaseStorefrontOrderingSource,
} from './sources';

/** Answers rpc calls from a queue per function and records what was sent. */
class ScriptedClient implements OrdersClientLike {
  readonly calls: { fn: string; args: Record<string, unknown> }[] = [];
  private readonly queues = new Map<string, PostgrestResponse[]>();

  respond(fn: string, data: unknown, error: PostgrestResponse['error'] = null): this {
    this.queues.set(fn, [...(this.queues.get(fn) ?? []), { data, error }]);
    return this;
  }

  rpc(fn: string, args: Record<string, unknown> = {}): PromiseLike<PostgrestResponse> {
    this.calls.push({ fn, args });
    const next = this.queues.get(fn)?.shift() ?? { data: null, error: null };
    return Promise.resolve(next);
  }

  last(fn: string): Record<string, unknown> | undefined {
    return [...this.calls].reverse().find((c) => c.fn === fn)?.args;
  }
}

const ORDER_ID = 'e0000000-0000-4000-8000-000000000001';
const LINE_ID = 'e1000000-0000-4000-8000-000000000001';
const META = {
  actor: SYSTEM_ACTOR,
  correlationId: 'corr-1',
  now: new Date('2026-04-01T04:00:00Z'),
};

function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ORDER_ID,
    organizationId: FIXTURE_ORG,
    branchId: null,
    number: 'ORD/2026-27/0001',
    customerId: 'cccccccc-0000-4000-8000-000000000001',
    userId: FIXTURE_SHOPPER,
    status: 'out_for_delivery',
    paymentMode: 'pay_on_delivery',
    paymentStatus: 'unpaid',
    deliveryAddress: {
      name: 'Asha',
      phone: '+919876543210',
      line1: '12 Marine Drive',
      city: 'Mumbai',
      pincode: '400001',
    },
    deliverySlot: { date: '2026-04-02', start: '10:00', end: '11:00' },
    currency: 'INR',
    subtotalMinor: '20000',
    discountMinor: '0',
    taxMinor: '1000',
    deliveryFeeMinor: '4000',
    totalMinor: '25000',
    refundedMinor: '0',
    invoiceId: null,
    paymentId: null,
    stockIssuedBy: null,
    notes: null,
    cancelReason: null,
    cancelledBy: null,
    returnWindowDays: 7,
    placedAt: '2026-04-01T03:30:00.000Z',
    confirmedAt: '2026-04-01T03:40:00.000Z',
    packedAt: '2026-04-01T03:50:00.000Z',
    shippedAt: null,
    outForDeliveryAt: '2026-04-01T04:00:00.000Z',
    deliveredAt: null,
    cancelledAt: null,
    returnedAt: null,
    version: 4,
    createdAt: '2026-04-01T03:30:00.000Z',
    updatedAt: '2026-04-01T04:00:00.000Z',
    fulfilment: {
      method: 'own_delivery',
      assigneeUserId: FIXTURE_STAFF,
      courierName: null,
      trackingNumber: null,
      trackingUrl: null,
      dispatchedAt: '2026-04-01T04:00:00.000Z',
      proof: null,
      otp: {
        issuedAt: '2026-04-01T04:00:00.000Z',
        expiresAt: '2026-04-02T04:00:00.000Z',
        attempts: 1,
        maxAttempts: 5,
      },
    },
    lines: [
      {
        id: LINE_ID,
        lineNo: 1,
        snapshot: {
          productId: 'd0000000-0000-4000-8000-000000000001',
          variantId: VARIANT_TEA,
          type: 'product',
          name: 'Masala Chai',
          variantName: null,
          sku: 'CHAI-250',
          barcode: null,
          hsnSac: '0902',
          unit: 'pcs',
          taxRateBasisPoints: 500,
          cessBasisPoints: 0,
          isTaxInclusive: false,
          currency: 'INR',
          sellingMinor: 10000,
          mrpMinor: 12000,
          wholesaleTiers: [{ minQty: 10, priceMinor: 9000 }],
          categoryId: null,
          categoryPath: null,
        },
        quantityScaled: '2000',
        unit: 'pcs',
        unitPriceMinor: '10000',
        discountMinor: '0',
        taxableMinor: '20000',
        taxMinor: '1000',
        totalMinor: '21000',
      },
    ],
    ...overrides,
  };
}

function repositories() {
  const client = new ScriptedClient();
  const service = new ScriptedClient();
  return { client, service, orders: new SupabaseOrderRepository(client, service) };
}

describe('SupabaseOrderRepository', () => {
  it('places with the draft payload (string amounts) and maps the order back', async () => {
    const { client, orders } = repositories();
    client.respond('orders_place', { order: orderRow({ status: 'placed' }), replayed: false });
    const draft = aDraft();
    const placed = await orders.place(draft, META);
    expect(placed.ok && placed.value.order.status).toBe('placed');
    expect(client.last('orders_place')).toEqual({
      p_payload: placePayload(draft),
      p_correlation_id: 'corr-1',
    });
    expect(placePayload(draft)).toMatchObject({
      fulfilment: 'delivery',
      lines: [{ variantId: VARIANT_TEA, quantityScaled: '2000', expectedUnitPriceMinor: '10000' }],
    });
  });

  it('maps every part of the order row and hides other tenants', async () => {
    const { client, orders } = repositories();
    client.respond('orders_get', orderRow()).respond('orders_get', orderRow());
    const found = await orders.findById(FIXTURE_ORG, asId(ORDER_ID));
    expect(found.ok).toBe(true);
    const order = found.ok ? found.value : null;
    expect(order?.props.totals.total.equals(Money.of(25_000, 'INR'))).toBe(true);
    expect(order?.props.lines[0]?.quantity.toDecimalString()).toBe('2');
    expect(order?.props.lines[0]?.snapshot.wholesaleTiers[0]?.minQuantity).toBe(10);
    expect(order?.props.fulfilment).toMatchObject({
      method: 'own_delivery',
      otp: { attempts: 1, maxAttempts: 5 },
    });
    expect(order?.props.deliveryAddress).toMatchObject({ line2: null, latitude: null });
    const other = await orders.findById(FIXTURE_OTHER_ORG, asId(ORDER_ID));
    expect(other).toEqual({ ok: true, value: null });
  });

  it('pages with the decoded cursor and filters', async () => {
    const { client, orders } = repositories();
    client.respond('orders_list', {
      items: [orderRow()],
      nextCursor: { at: '2026-04-01T03:30:00.000Z', id: ORDER_ID },
    });
    const page = await orders.list({
      organizationId: FIXTURE_ORG,
      statuses: ['placed'],
      paymentStatuses: null,
      method: null,
      branchIds: null,
      customerId: null,
      placedFrom: null,
      placedTo: null,
      search: 'ORD',
      page: { limit: 10 },
    });
    expect(page.ok && page.value.items).toHaveLength(1);
    expect(client.last('orders_list')).toEqual({
      p_org: FIXTURE_ORG,
      p_filter: { statuses: ['placed'], search: 'ORD' },
      p_limit: 10,
      p_cursor: null,
    });
    const cursor = page.ok ? page.value.nextCursor : null;
    client.respond('orders_list', { items: [], nextCursor: null });
    await orders.list({
      organizationId: FIXTURE_ORG,
      statuses: null,
      paymentStatuses: null,
      method: null,
      branchIds: null,
      customerId: null,
      placedFrom: null,
      placedTo: null,
      search: null,
      page: cursor === null ? { limit: 10 } : { limit: 10, cursor },
    });
    expect(client.last('orders_list')?.p_cursor).toEqual({
      at: '2026-04-01T03:30:00.000Z',
      id: ORDER_ID,
    });
  });

  it('sends status changes with their meta and the expected version', async () => {
    const { client, orders } = repositories();
    client.respond('orders_transition', orderRow({ status: 'shipped' }));
    const change: StatusChange = {
      from: 'packed',
      to: 'shipped',
      action: 'ship',
      actor: SYSTEM_ACTOR,
      at: META.now,
      note: 'Fragile',
      courier: { courierName: 'Delhivery', trackingNumber: 'DL-1', trackingUrl: null },
      assigneeUserId: null,
      cancelReason: null,
      paymentCollected: false,
      payment: {
        paymentId: asId('f0000000-0000-4000-8000-000000000001'),
        amount: Money.of(25_000, 'INR'),
        capturedAt: META.now,
      },
    };
    const saved = await orders.saveTransition(aPlacedOrder(), change, 3, META);
    expect(saved.ok && saved.value.status).toBe('shipped');
    expect(client.last('orders_transition')).toMatchObject({
      p_to: 'shipped',
      p_note: 'Fragile',
      p_expected_version: 3,
      p_meta: {
        courierName: 'Delhivery',
        trackingNumber: 'DL-1',
        payment: {
          paymentId: 'f0000000-0000-4000-8000-000000000001',
          amountMinor: '25000',
          currency: 'INR',
        },
      },
    });
    expect(
      transitionMeta({
        ...change,
        courier: null,
        payment: null,
        paymentCollected: true,
        cancelReason: 'x',
      }),
    ).toEqual({
      paymentCollected: true,
      cancelReason: 'x',
    });
  });

  it('verifies OTPs through orders_capture_proof and issues them with the service client', async () => {
    const { client, service, orders } = repositories();
    client.respond('orders_capture_proof', {
      verdict: 'invalid',
      attemptsLeft: 3,
      order: orderRow(),
    });
    const outcome = await orders.verifyOtp(aPlacedOrder(), 'f'.repeat(64), META);
    expect(outcome.ok && outcome.value).toMatchObject({ verdict: 'invalid', attemptsLeft: 3 });
    expect(client.last('orders_capture_proof')).toMatchObject({
      p_method: 'otp',
      p_otp_hash: 'f'.repeat(64),
    });
    service.respond('orders_issue_delivery_otp', orderRow());
    const state = {
      issuedAt: META.now,
      expiresAt: new Date('2026-04-02T04:00:00Z'),
      attempts: 0,
      maxAttempts: 5,
    };
    expect((await orders.issueOtp(aPlacedOrder(), { hash: 'a'.repeat(64), state }, META)).ok).toBe(
      true,
    );
    expect(service.last('orders_issue_delivery_otp')).toMatchObject({
      p_expires_at: '2026-04-02T04:00:00.000Z',
      p_max_attempts: 5,
    });
    expect(client.last('orders_issue_delivery_otp')).toBeUndefined();
  });

  it('maps SQL errors to domain errors and refuses malformed rows', async () => {
    const { client, orders } = repositories();
    client.respond('orders_place', null, {
      message: 'ORDER_SLOT_FULL: 2026-04-02 10:00',
      code: 'P0001',
    });
    const full = await orders.place(aDraft(), META);
    expect(full.ok || full.error.code).toBe('ORDER_SLOT_FULL');
    client.respond('orders_get', { id: 'nope' });
    const bad = await orders.findById(FIXTURE_ORG, asId(ORDER_ID));
    expect(bad.ok || bad.error.code).toBe('ROW_SHAPE_INVALID');
    expect(mapSupabaseError({ message: 'permission denied', code: '42501' }).code).toBe(
      'FORBIDDEN',
    );
    expect(mapSupabaseError({ message: 'CUSTOMER_NOT_FOUND: x' }).code).toBe('NOT_FOUND');
    expect(mapSupabaseError({ message: 'boom', code: 'XX000' }).code).toBe('UNEXPECTED');
  });

  it('reads slot usage, refunds and merges', async () => {
    const { client, orders } = repositories();
    client.respond('orders_slot_usage', [{ date: '2026-04-02', start: '10:00', count: 2 }]);
    const usage = await orders.slotUsage(FIXTURE_ORG, '2026-04-01', '2026-04-03');
    expect(usage.ok && usage.value.get('2026-04-02 10:00')).toBe(2);
    client.respond('orders_record_refund', { outcome: 'duplicate', order: orderRow() });
    const refund = await orders.recordRefund(
      aPlacedOrder(),
      { refundId: asId('f3000000-0000-4000-8000-000000000001'), amount: Money.of(100, 'INR') },
      META,
    );
    expect(refund).toEqual({ ok: true, value: 'duplicate' });
    client.respond('orders_merge_customers', 3);
    expect(
      await orders.mergeCustomers(FIXTURE_ORG, asId('cccccccc-0000-4000-8000-00000000000f'), []),
    ).toEqual({ ok: true, value: 3 });
  });
});

describe('SupabaseReturnRepository, settings and sources', () => {
  const returnRow = {
    id: 'e9000000-0000-4000-8000-000000000001',
    orderId: ORDER_ID,
    organizationId: FIXTURE_ORG,
    customerId: 'cccccccc-0000-4000-8000-000000000001',
    status: 'approved',
    reason: 'Damaged',
    lines: [{ orderLineId: LINE_ID, quantityScaled: '1000', unit: 'pcs', amountMinor: '10500' }],
    refundMinor: '10500',
    currency: 'INR',
    refundRoute: null,
    creditNoteId: null,
    refundId: null,
    decisionNote: null,
    requestedBy: FIXTURE_SHOPPER,
    decidedBy: FIXTURE_STAFF,
    requestedAt: '2026-04-02T04:00:00.000Z',
    decidedAt: '2026-04-02T05:00:00.000Z',
    completedAt: null,
    version: 2,
  };

  it('completes a return with its outcome and maps both rows', async () => {
    const client = new ScriptedClient();
    const returns = new SupabaseReturnRepository(client);
    client.respond('orders_get_return', returnRow);
    const found = await returns.findById(FIXTURE_ORG, asId(returnRow.id));
    const request = found.ok ? found.value : null;
    expect(request?.props.refundAmount.amount).toBe(10_500n);
    if (request === null) throw new Error('return missing');
    request.complete({ refundRoute: 'offline', creditNoteId: null, refundId: null }, META.now);
    client.respond('orders_complete_return', {
      order: orderRow({ status: 'returned' }),
      request: {
        ...returnRow,
        status: 'completed',
        refundRoute: 'offline',
        completedAt: '2026-04-02T06:00:00.000Z',
        version: 3,
      },
    });
    const order = Order.rehydrate({ ...aPlacedOrder().props, status: 'delivered' });
    const change = order.markReturned(
      { kind: 'business', userId: FIXTURE_STAFF },
      META.now,
      'Done',
    );
    if (!change.ok) throw new Error(change.error.code);
    const done = await returns.complete(order, request, change.value, false, META);
    expect(done.ok && done.value.request.props.status).toBe('completed');
    expect(client.last('orders_complete_return')).toMatchObject({
      p_refund_route: 'offline',
      p_stock_returned_by_credit_note: false,
      p_expected_version: 2,
      p_note: 'Done',
    });
    expect(ReturnRequest.rehydrate(request.props).isOpen).toBe(false);
  });

  it('saves settings as the camelCase document and reads them back', async () => {
    const client = new ScriptedClient();
    const settings = new SupabaseOrderSettingsRepository(client);
    const row = { ...aSettings(), organizationId: FIXTURE_ORG, version: 1 };
    client.respond('orders_save_settings', row);
    const saved = await settings.save(aSettings({ returnWindowDays: 3 }), 0);
    expect(saved.ok && saved.value.version).toBe(1);
    expect(client.last('orders_save_settings')).toMatchObject({
      p_expected_version: 0,
      p_settings: { returnWindowDays: 3 },
    });
  });

  it('reads the storefront, checkout items, availability and invoice sources', async () => {
    const client = new ScriptedClient();
    client.respond('orders_storefront', {
      organizationId: FIXTURE_ORG,
      organizationName: 'Chai Point',
      acceptingOrders: true,
      orderingMode: 'pay_online',
      pickup: true,
      homeDelivery: true,
      deliveryFeeMinor: '4000',
      minimumOrderMinor: '0',
      freeDeliveryAboveMinor: null,
      serviceAreas: [{ kind: 'pincode', value: '400001' }],
      location: null,
      timezone: 'Asia/Kolkata',
      currency: 'INR',
    });
    const storefront = await new SupabaseStorefrontOrderingSource(client).get(FIXTURE_ORG);
    expect(storefront.ok && storefront.value?.charges.deliveryFee.amount).toBe(4000n);
    client.respond('orders_storefront_items', [
      { snapshot: orderRow().lines[0]?.snapshot, available: true, tracked: true },
    ]);
    const items = await new SupabaseOrderCatalog(client).items(FIXTURE_ORG, [VARIANT_TEA]);
    expect(items.ok && items.value[0]?.snapshot.sellingPrice.amount).toBe(10_000n);
    client.respond('inventory_public_availability', [{ variantId: VARIANT_TEA, inStock: true }]);
    const other = asId<'VariantId'>('d0000000-0000-4000-8000-0000000000ff');
    const stock = await new SupabaseStockAvailability(client).inStock(FIXTURE_ORG, [
      VARIANT_TEA,
      other,
    ]);
    expect(stock.ok && [...stock.value.values()]).toEqual([true, false]);
    const service = new ScriptedClient().respond('orders_invoice_order', ORDER_ID);
    const source = await new SupabaseInvoiceSourceLookup(service).orderOf(
      FIXTURE_ORG,
      asId('f2000000-0000-4000-8000-000000000001'),
    );
    expect(source).toEqual({ ok: true, value: ORDER_ID });
  });
});

describe('real supabase-js client', () => {
  it('fits the structural client and builds the module without a network call', () => {
    const real = createClient('http://127.0.0.1:54321', 'public-anon-key');
    const builder = asClientLike(real).rpc('orders_get', { p_order_id: ORDER_ID });
    expect(typeof builder.then).toBe('function');
    const ids = { next: <B extends string>() => asId<B>(ORDER_ID) };
    const { module, deps } = createSupabaseOrdersFulfillment({
      client: real,
      serviceClient: real,
      invoicing: new MockOrderInvoicing(ids),
      refunds: new MockPaymentRefunds(ids),
      otpSender: new MockDeliveryOtpSender(),
    });
    expect(Object.keys(module.useCases)).toHaveLength(15);
    expect(deps.orders).toBeInstanceOf(SupabaseOrderRepository);
  });
});
