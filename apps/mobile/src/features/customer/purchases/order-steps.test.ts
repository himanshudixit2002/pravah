import { DAY, iso, NOW, order } from '../testing/fixtures';
import {
  canCancelOrder,
  canRequestReturn,
  deliveredBy,
  orderSteps,
  orderTone,
  type OrderForSteps,
} from './order-steps';

const label = (key: string) => key;
const time = (value: string) => value.slice(0, 10);
const shape = (input: OrderForSteps) => orderSteps(input, label, time).map((step) => [step.id, step.status]);

const at = {
  placedAt: iso(-4 * DAY),
  confirmedAt: iso(-3 * DAY),
  packedAt: iso(-2 * DAY),
  shippedAt: iso(-DAY),
  outForDeliveryAt: iso(-3_600_000),
  deliveredAt: iso(-60_000),
};

function timestamps(reached: Partial<typeof at>) {
  return {
    placedAt: at.placedAt,
    confirmedAt: null,
    packedAt: null,
    shippedAt: null,
    outForDeliveryAt: null,
    deliveredAt: null,
    cancelledAt: null,
    returnedAt: null,
    ...reached,
  };
}

describe('orderSteps', () => {
  it('walks a pickup order from placed to picked up, with "ready" for packed', () => {
    expect(shape(order({ fulfilmentMethod: 'pickup', status: 'packed', timestamps: timestamps({ confirmedAt: at.confirmedAt, packedAt: at.packedAt }) }))).toEqual([
      ['placed', 'done'],
      ['confirmed', 'done'],
      ['readyForPickup', 'active'],
      ['pickedUp', 'pending'],
    ]);
  });

  it('shows own delivery going out, then delivered', () => {
    expect(shape(order({ status: 'out_for_delivery' }))).toEqual([
      ['placed', 'done'],
      ['confirmed', 'done'],
      ['packed', 'done'],
      ['outForDelivery', 'active'],
      ['delivered', 'pending'],
    ]);
    expect(shape(order({ status: 'delivered' })).every(([, status]) => status === 'done')).toBe(true);
  });

  it('includes the courier hand-over and drops an unscanned last mile once delivered', () => {
    expect(shape(order({ fulfilmentMethod: 'courier', status: 'shipped' }))).toEqual([
      ['placed', 'done'],
      ['confirmed', 'done'],
      ['packed', 'done'],
      ['shipped', 'active'],
      ['outForDelivery', 'pending'],
      ['delivered', 'pending'],
    ]);
    expect(
      shape(
        order({
          fulfilmentMethod: 'courier',
          status: 'delivered',
          timestamps: { ...timestamps(at), outForDeliveryAt: null },
        }),
      ),
    ).toEqual([
      ['placed', 'done'],
      ['confirmed', 'done'],
      ['packed', 'done'],
      ['shipped', 'done'],
      ['delivered', 'done'],
    ]);
  });

  it('ends a cancelled order with an error step after the steps it reached', () => {
    const steps = orderSteps(
      order({
        status: 'cancelled',
        timestamps: { ...timestamps({ confirmedAt: at.confirmedAt }), cancelledAt: iso(-DAY) },
      }),
      label,
      time,
    );
    expect(steps.map((step) => [step.id, step.status, step.time])).toEqual([
      ['placed', 'done', at.placedAt.slice(0, 10)],
      ['confirmed', 'done', at.confirmedAt.slice(0, 10)],
      ['cancelled', 'error', iso(-DAY).slice(0, 10)],
    ]);
  });

  it('adds the return after delivery', () => {
    const steps = shape(order({ status: 'returned', timestamps: { ...timestamps(at), returnedAt: iso(0) } }));
    expect(steps.at(-1)).toEqual(['returned', 'done']);
  });

  it('only times the steps that happened', () => {
    const steps = orderSteps(order({ status: 'confirmed', timestamps: timestamps({ confirmedAt: at.confirmedAt }) }), label, time);
    expect(steps.map((step) => step.time)).toEqual([
      at.placedAt.slice(0, 10),
      at.confirmedAt.slice(0, 10),
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('customer actions', () => {
  it('lets the customer cancel until the order is packed', () => {
    expect(canCancelOrder(order({ status: 'placed' }))).toBe(true);
    expect(canCancelOrder(order({ status: 'confirmed' }))).toBe(true);
    expect(canCancelOrder(order({ status: 'packed' }))).toBe(false);
    expect(canCancelOrder(order({ status: 'delivered' }))).toBe(false);
  });

  it('opens returns only after delivery, in the window, with none open', () => {
    const delivered = order({ status: 'delivered', returnDeadline: iso(2 * DAY) });
    expect(canRequestReturn(delivered, NOW)).toBe(true);
    expect(canRequestReturn({ ...delivered, returnDeadline: iso(-1) }, NOW)).toBe(false);
    expect(canRequestReturn({ ...delivered, returnDeadline: null }, NOW)).toBe(false);
    expect(canRequestReturn({ ...delivered, status: 'out_for_delivery' }, NOW)).toBe(false);
    expect(
      canRequestReturn(
        {
          ...delivered,
          returns: [
            {
              id: 'r',
              status: 'requested',
              reason: 'Damaged',
              refundAmount: { amount: '0', currency: 'INR' },
              decisionNote: null,
              requestedAt: iso(-DAY),
              decidedAt: null,
            },
          ],
        },
        NOW,
      ),
    ).toBe(false);
  });

  it('names who delivers and colours statuses', () => {
    expect(deliveredBy(order({ fulfilmentMethod: 'pickup' }))).toEqual({ kind: 'pickup' });
    expect(deliveredBy(order({ fulfilmentMethod: 'own_delivery' }))).toEqual({ kind: 'business' });
    expect(deliveredBy(order({ fulfilmentMethod: 'courier', courierName: 'Delhivery' }))).toEqual({
      kind: 'courier',
      name: 'Delhivery',
    });
    expect(orderTone('delivered')).toBe('success');
    expect(orderTone('cancelled')).toBe('danger');
    expect(orderTone('placed')).toBe('info');
  });
});
