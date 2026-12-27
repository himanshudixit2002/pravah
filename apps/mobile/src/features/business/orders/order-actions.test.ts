import { ORDER_STATUSES, type OrderSummaryDto } from '../data/gateways/orders';
import { businessActions } from './order-actions';

type Facts = Pick<OrderSummaryDto, 'status' | 'fulfilmentMethod' | 'paymentMode' | 'paymentStatus'>;

function facts(overrides: Partial<Facts>): Facts {
  return {
    status: 'placed',
    fulfilmentMethod: 'own_delivery',
    paymentMode: 'pay_on_delivery',
    paymentStatus: 'unpaid',
    ...overrides,
  };
}

const actionsOf = (overrides: Partial<Facts>) =>
  businessActions(facts(overrides)).map((view) => view.action);

describe('businessActions', () => {
  it('confirms or cancels a new order', () => {
    expect(actionsOf({ status: 'placed' })).toEqual(['confirm', 'cancel']);
  });

  it('holds confirmation of an online-payment order until it is paid', () => {
    const [unpaid] = businessActions(facts({ paymentMode: 'pay_online', paymentStatus: 'unpaid' }));
    const [paid] = businessActions(facts({ paymentMode: 'pay_online', paymentStatus: 'paid' }));

    expect(unpaid?.blockedBy).toBe('awaitingPayment');
    expect(paid?.blockedBy).toBeNull();
  });

  it('takes a packed order the way its fulfilment method goes', () => {
    expect(actionsOf({ status: 'packed', fulfilmentMethod: 'pickup' })).toEqual([
      'deliver',
      'cancel',
    ]);
    expect(actionsOf({ status: 'packed', fulfilmentMethod: 'courier' })).toEqual([
      'ship',
      'cancel',
    ]);
    expect(actionsOf({ status: 'packed', fulfilmentMethod: 'own_delivery' })).toEqual([
      'start_delivery',
      'cancel',
    ]);
  });

  it('asks for courier details, an assignee or proof where the update needs them', () => {
    const input = (overrides: Partial<Facts>) => businessActions(facts(overrides))[0]?.input;

    expect(input({ status: 'packed', fulfilmentMethod: 'courier' })).toBe('courier');
    expect(input({ status: 'packed', fulfilmentMethod: 'own_delivery' })).toBe('assignee');
    expect(input({ status: 'out_for_delivery' })).toBe('proof');
    expect(input({ status: 'packed', fulfilmentMethod: 'pickup' })).toBe('note');
  });

  it('completes a delivery with proof and lets a courier order record its last mile', () => {
    expect(actionsOf({ status: 'shipped', fulfilmentMethod: 'courier' })).toEqual([
      'deliver',
      'start_delivery',
    ]);
    expect(actionsOf({ status: 'out_for_delivery' })).toEqual(['deliver']);
  });

  it('never offers cancelling once the order has shipped', () => {
    for (const status of ['shipped', 'out_for_delivery', 'delivered'] as const) {
      expect(actionsOf({ status })).not.toContain('cancel');
    }
  });

  it('records a return after delivery and offers nothing for closed orders', () => {
    expect(actionsOf({ status: 'delivered' })).toEqual(['return']);
    expect(actionsOf({ status: 'cancelled' })).toEqual([]);
    expect(actionsOf({ status: 'returned' })).toEqual([]);
  });

  it('has an answer for every status', () => {
    for (const status of ORDER_STATUSES) {
      expect(() => businessActions(facts({ status }))).not.toThrow();
    }
  });
});
