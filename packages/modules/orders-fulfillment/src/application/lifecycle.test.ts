import { asId, defineError } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { FIXTURE_BRANCH, FIXTURE_ORG, FIXTURE_STAFF, aSettings } from '../domain/testing/fixtures';
import { type RecordingStockReservations } from '../infrastructure/in-memory/stock-reservations';
import { createOrdersTestKit, type OrdersTestKit } from '../infrastructure/test-kit';

function value<T>(result: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.value;
}

function code(result: { ok: boolean; error?: { code: string } }): string {
  return result.ok ? 'ok' : (result.error?.code ?? 'unknown');
}

async function placed(kit: OrdersTestKit, overrides = {}) {
  return value(await kit.module.useCases.placeOrder.execute(kit.checkout(overrides), kit.shopper()))
    .order;
}

const reservations = (kit: OrdersTestKit) =>
  kit.module.fakes.reservations as RecordingStockReservations;

describe('own-staff delivery', () => {
  it('reserves on confirm, sends an OTP, verifies it and issues stock on delivery with an invoice', async () => {
    const kit = createOrdersTestKit();
    const uc = kit.module.useCases;
    const order = await placed(kit);
    expect(reservations(kit).stateOf(order.id)).toBeNull();

    const confirmed = value(
      await uc.confirmOrder.execute({ orderId: order.id, expectedVersion: 1 }, kit.staff()),
    );
    expect(confirmed).toMatchObject({ status: 'confirmed', version: 2 });
    expect(reservations(kit).stateOf(order.id)).toBe('active');

    value(await uc.packOrder.execute({ orderId: order.id }, kit.staff()));
    const out = value(
      await uc.startDelivery.execute(
        { orderId: order.id, assigneeUserId: FIXTURE_STAFF },
        kit.staff(),
      ),
    );
    expect(out.fulfilment).toMatchObject({
      method: 'own_delivery',
      assigneeUserId: FIXTURE_STAFF,
      otp: { attemptsLeft: 5 },
    });
    const code6 = kit.module.fakes.otpSender.lastCodeFor(order.id);
    expect(code6).toMatch(/^\d{6}$/);
    expect(kit.module.fakes.store.otps.get(order.id)?.hash).not.toContain(code6 ?? 'x');

    const wrong = code6 === '000000' ? '111111' : '000000';
    const refused = await uc.captureProofOfDelivery.execute(
      { orderId: order.id, method: 'otp', otp: wrong },
      kit.staff(),
    );
    expect(code(refused)).toBe('ORDER_OTP_INVALID');
    if (!refused.ok) expect(refused.error.details).toMatchObject({ attemptsLeft: 4 });

    const proven = value(
      await uc.captureProofOfDelivery.execute(
        { orderId: order.id, method: 'otp', otp: code6 ?? '' },
        kit.staff(),
      ),
    );
    expect(proven.fulfilment.proof).toMatchObject({ type: 'otp', fileId: null });
    expect(kit.bus.ofName('DeliveryProofCaptured')).toHaveLength(1);

    const delivered = value(
      await uc.markDelivered.execute({ orderId: order.id, paymentCollected: true }, kit.staff()),
    );
    expect(delivered).toMatchObject({ status: 'delivered', paymentStatus: 'paid' });
    expect(delivered.invoiceId).not.toBeNull();
    expect(reservations(kit).stateOf(order.id)).toBe('consumed');
    expect(kit.module.fakes.invoicing.invoices.get(order.id)?.issuedStock).toBe(false);
    expect(delivered.returnDeadline).not.toBeNull();

    const statuses = kit.bus.ofName('OrderStatusChanged').map((e) => e.payload.toStatus);
    expect(statuses).toEqual(['placed', 'confirmed', 'packed', 'out_for_delivery', 'delivered']);
    const timeline = value(
      await kit.module.queries.getOrderTimeline.execute({ orderId: order.id }, kit.owner()),
    );
    expect(timeline.entries.map((e) => e.kind)).toEqual([
      'status',
      'status',
      'status',
      'status',
      'proof',
      'proof',
      'status',
      'invoice',
    ]);
  });

  it('locks the OTP after five wrong tries and expires it', async () => {
    const kit = createOrdersTestKit();
    const uc = kit.module.useCases;
    const order = await placed(kit);
    value(await uc.confirmOrder.execute({ orderId: order.id }, kit.staff()));
    value(await uc.packOrder.execute({ orderId: order.id }, kit.staff()));
    value(
      await uc.startDelivery.execute(
        { orderId: order.id, assigneeUserId: FIXTURE_STAFF },
        kit.staff(),
      ),
    );
    const right = kit.module.fakes.otpSender.lastCodeFor(order.id) ?? '';
    const wrong = right === '999999' ? '999998' : '999999';
    for (let i = 0; i < 5; i += 1) {
      await uc.captureProofOfDelivery.execute(
        { orderId: order.id, method: 'otp', otp: wrong },
        kit.staff(),
      );
    }
    expect(
      code(
        await uc.captureProofOfDelivery.execute(
          { orderId: order.id, method: 'otp', otp: right },
          kit.staff(),
        ),
      ),
    ).toBe('ORDER_OTP_LOCKED');
    value(await uc.resendDeliveryOtp.execute({ orderId: order.id }, kit.staff()));
    kit.clock.advance(25 * 3_600_000);
    const fresh = kit.module.fakes.otpSender.lastCodeFor(order.id) ?? '';
    expect(
      code(
        await uc.captureProofOfDelivery.execute(
          { orderId: order.id, method: 'otp', otp: fresh },
          kit.staff(),
        ),
      ),
    ).toBe('ORDER_OTP_EXPIRED');
  });

  it('requires proof when the business asks for it and validates the assignee', async () => {
    const kit = createOrdersTestKit();
    kit.module.fakes.store.settings.set(
      FIXTURE_ORG,
      aSettings({ requireDeliveryProof: true, deliveryOtp: false, version: 1 }),
    );
    const uc = kit.module.useCases;
    const order = await placed(kit);
    value(await uc.confirmOrder.execute({ orderId: order.id }, kit.staff()));
    value(await uc.packOrder.execute({ orderId: order.id }, kit.staff()));
    const stranger = asId<'UserId'>('dddddddd-0000-4000-8000-000000000009');
    expect(
      code(
        await uc.startDelivery.execute(
          { orderId: order.id, assigneeUserId: stranger },
          kit.staff(),
        ),
      ),
    ).toBe('ORDER_ASSIGNEE_NOT_MEMBER');
    expect(code(await uc.startDelivery.execute({ orderId: order.id }, kit.staff()))).toBe(
      'ORDER_ASSIGNEE_REQUIRED',
    );
    const out = value(
      await uc.startDelivery.execute(
        { orderId: order.id, assigneeUserId: FIXTURE_STAFF },
        kit.staff(),
      ),
    );
    expect(out.fulfilment.otp).toBeNull();
    expect(code(await uc.markDelivered.execute({ orderId: order.id }, kit.staff()))).toBe(
      'ORDER_PROOF_REQUIRED',
    );
    expect(
      code(
        await uc.captureProofOfDelivery.execute(
          { orderId: order.id, method: 'otp', otp: '123456' },
          kit.staff(),
        ),
      ),
    ).toBe('ORDER_OTP_NOT_ISSUED');
    const photo = value(
      await uc.captureProofOfDelivery.execute(
        { orderId: order.id, method: 'photo', fileId: 'f1000000-0000-4000-8000-000000000001' },
        kit.staff(),
      ),
    );
    expect(photo.fulfilment.proof?.type).toBe('photo');
    expect(
      code(
        await uc.captureProofOfDelivery.execute(
          { orderId: order.id, method: 'photo', fileId: 'f1000000-0000-4000-8000-000000000002' },
          kit.staff(),
        ),
      ),
    ).toBe('ORDER_PROOF_ALREADY_CAPTURED');
    expect(code(await uc.markDelivered.execute({ orderId: order.id }, kit.staff()))).toBe('ok');
  });

  it('leaves a note and keeps going when the OTP cannot be sent', async () => {
    const kit = createOrdersTestKit();
    const uc = kit.module.useCases;
    const order = await placed(kit);
    value(await uc.confirmOrder.execute({ orderId: order.id }, kit.staff()));
    value(await uc.packOrder.execute({ orderId: order.id }, kit.staff()));
    kit.module.fakes.otpSender.failNext(SmsDown());
    const out = value(
      await uc.startDelivery.execute(
        { orderId: order.id, assigneeUserId: FIXTURE_STAFF },
        kit.staff(),
      ),
    );
    expect(out.status).toBe('out_for_delivery');
    const timeline = value(
      await kit.module.queries.getOrderTimeline.execute({ orderId: order.id }, kit.owner()),
    );
    expect(timeline.entries.at(-1)).toMatchObject({
      kind: 'note',
      visibility: 'internal',
      meta: { error: 'SMS_DOWN' },
    });
  });
});

const SmsDown = defineError('SMS_DOWN', 'The SMS provider is down');

describe('courier and pickup', () => {
  it('ships with a known courier link and follows the last mile', async () => {
    const kit = createOrdersTestKit();
    const uc = kit.module.useCases;
    const order = await placed(kit);
    value(await uc.confirmOrder.execute({ orderId: order.id }, kit.staff()));
    expect(
      code(
        await uc.shipOrder.execute(
          { orderId: order.id, courierName: 'Delhivery', trackingNumber: 'DL1' },
          kit.staff(),
        ),
      ),
    ).toBe('INVALID_STATE_TRANSITION');
    expect(kit.module.fakes.courier.dispatched).toHaveLength(0);
    value(await uc.packOrder.execute({ orderId: order.id }, kit.staff()));
    const shipped = value(
      await uc.shipOrder.execute(
        { orderId: order.id, courierName: 'Delhivery', trackingNumber: 'DL-123' },
        kit.staff(),
      ),
    );
    expect(shipped.fulfilment).toMatchObject({
      method: 'courier',
      trackingNumber: 'DL-123',
      trackingUrl: 'https://www.delhivery.com/track/package/DL-123',
    });
    expect(kit.bus.ofName('OrderStatusChanged').at(-1)?.payload).toMatchObject({
      toStatus: 'shipped',
      trackingNumber: 'DL-123',
    });
    value(await uc.startDelivery.execute({ orderId: order.id }, kit.staff()));
    expect(kit.module.fakes.otpSender.sent).toHaveLength(0);
    value(await uc.markDelivered.execute({ orderId: order.id }, kit.staff()));
  });

  it('hands a pickup over at the counter and refuses courier steps', async () => {
    const kit = createOrdersTestKit();
    const uc = kit.module.useCases;
    const order = await placed(kit, {
      fulfilment: 'pickup',
      paymentMode: 'pay_at_store',
      deliveryAddress: null,
    });
    value(await uc.confirmOrder.execute({ orderId: order.id }, kit.staff()));
    value(await uc.packOrder.execute({ orderId: order.id }, kit.staff()));
    expect(
      code(
        await uc.shipOrder.execute(
          { orderId: order.id, courierName: 'DTDC', trackingNumber: 'X1' },
          kit.staff(),
        ),
      ),
    ).toBe('ORDER_WRONG_FULFILMENT');
    const done = value(
      await uc.markDelivered.execute({ orderId: order.id, paymentCollected: true }, kit.staff()),
    );
    expect(done).toMatchObject({ status: 'delivered', paymentStatus: 'paid' });
  });
});

describe('access and concurrency', () => {
  it('needs order.manage, hides other branches and refuses stale versions', async () => {
    const kit = createOrdersTestKit();
    const uc = kit.module.useCases;
    const order = await placed(kit);
    const viewer = kit.context({ permissions: ['order.view'] });
    expect(code(await uc.confirmOrder.execute({ orderId: order.id }, viewer))).toBe('FORBIDDEN');
    const elsewhere = kit.staff([asId<'BranchId'>('aaaaaaaa-0000-4000-8000-00000000b099')]);
    expect(code(await uc.confirmOrder.execute({ orderId: order.id }, elsewhere))).toBe(
      'ORDER_NOT_FOUND',
    );
    expect(
      code(await uc.confirmOrder.execute({ orderId: order.id }, kit.staff([FIXTURE_BRANCH]))),
    ).toBe('ok');
    expect(
      code(await uc.packOrder.execute({ orderId: order.id, expectedVersion: 1 }, kit.staff())),
    ).toBe('CONFLICT');
    const otherTenant = kit.context({
      organizationId: asId('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
    });
    expect(
      code(await kit.module.queries.getOrder.execute({ orderId: order.id }, otherTenant)),
    ).toBe('ORDER_NOT_FOUND');
    expect(code(await uc.confirmOrder.execute({ orderId: order.id }, kit.shopper()))).toBe(
      'FORBIDDEN',
    );
  });
});
