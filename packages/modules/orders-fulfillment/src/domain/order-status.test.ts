import { describe, expect, it } from 'vitest';
import {
  CANCELLABLE_BY,
  actionFor,
  canCancel,
  checkTransition,
  isOpen,
  orderStatusMachine,
  type TransitionContext,
} from './order-status';
import { ACTOR_KINDS, ORDER_ACTIONS, ORDER_STATUSES, type OrderStatus } from './types';

/** Every allowed (from → to) pair; anything else must be refused. */
const ALLOWED: readonly (readonly [OrderStatus, OrderStatus])[] = [
  ['placed', 'confirmed'],
  ['placed', 'cancelled'],
  ['confirmed', 'packed'],
  ['confirmed', 'cancelled'],
  ['packed', 'shipped'],
  ['packed', 'out_for_delivery'],
  ['packed', 'delivered'],
  ['packed', 'cancelled'],
  ['shipped', 'out_for_delivery'],
  ['shipped', 'delivered'],
  ['out_for_delivery', 'delivered'],
  ['delivered', 'returned'],
];

const isAllowed = (from: OrderStatus, to: OrderStatus) =>
  ALLOWED.some(([f, t]) => f === from && t === to);

describe('order state machine', () => {
  it('allows exactly the listed pairs, for all 64 (from, to) combinations', () => {
    let checked = 0;
    for (const from of ORDER_STATUSES) {
      for (const to of ORDER_STATUSES) {
        expect(orderStatusMachine.canMove(from, to), `${from} -> ${to}`).toBe(isAllowed(from, to));
        expect(actionFor(from, to) !== null, `action ${from} -> ${to}`).toBe(isAllowed(from, to));
        checked += 1;
      }
    }
    expect(checked).toBe(64);
  });

  it('refuses every action the table does not list with INVALID_STATE_TRANSITION', () => {
    for (const from of ORDER_STATUSES) {
      for (const action of ORDER_ACTIONS) {
        const result = orderStatusMachine.transition(from, action);
        if (orderStatusMachine.canTransition(from, action)) {
          expect(result.ok).toBe(true);
        } else {
          expect(result.ok).toBe(false);
          if (!result.ok) {
            expect(result.error.code).toBe('INVALID_STATE_TRANSITION');
            expect(result.error.details).toMatchObject({ from, action });
          }
        }
      }
    }
  });

  it('has cancelled and returned as the only terminal states', () => {
    const terminal = ORDER_STATUSES.filter((s) => orderStatusMachine.isTerminal(s));
    expect(terminal).toEqual(['cancelled', 'returned']);
    expect(ORDER_STATUSES.filter(isOpen)).toEqual([
      'placed',
      'confirmed',
      'packed',
      'shipped',
      'out_for_delivery',
    ]);
  });

  it('names the action of each move', () => {
    expect(actionFor('placed', 'confirmed')).toBe('confirm');
    expect(actionFor('packed', 'shipped')).toBe('ship');
    expect(actionFor('shipped', 'out_for_delivery')).toBe('start_delivery');
    expect(actionFor('delivered', 'returned')).toBe('return');
    expect(actionFor('returned', 'delivered')).toBeNull();
  });
});

describe('cancel rules', () => {
  it('lets a customer cancel until packed, the business until shipped, the worker only before confirmation', () => {
    const expected: Record<string, OrderStatus[]> = {
      customer: ['placed', 'confirmed'],
      business: ['placed', 'confirmed', 'packed'],
      system: ['placed'],
    };
    for (const actor of ACTOR_KINDS) {
      expect(ORDER_STATUSES.filter((s) => canCancel(s, actor))).toEqual(expected[actor]);
      expect(CANCELLABLE_BY[actor]).toEqual(expected[actor]);
    }
  });

  it('reports ORDER_CANCEL_NOT_ALLOWED with the status and actor', () => {
    const result = checkTransition(context({ status: 'packed', actor: 'customer' }), 'cancel');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('ORDER_CANCEL_NOT_ALLOWED');
      expect(result.error.details).toMatchObject({ status: 'packed', actor: 'customer' });
    }
    expect(checkTransition(context({ status: 'packed', actor: 'business' }), 'cancel')).toEqual({
      ok: true,
      value: 'cancelled',
    });
    const shipped = checkTransition(context({ status: 'shipped', actor: 'business' }), 'cancel');
    expect(shipped.ok || shipped.error.code).toBe('INVALID_STATE_TRANSITION');
  });
});

function context(overrides: Partial<TransitionContext> = {}): TransitionContext {
  return {
    status: 'placed',
    method: 'own_delivery',
    paymentMode: 'pay_on_delivery',
    paymentStatus: 'unpaid',
    actor: 'business',
    ...overrides,
  };
}

describe('checkTransition guards', () => {
  it('confirms an online-payment order only once paid', () => {
    const unpaid = checkTransition(context({ paymentMode: 'pay_online' }), 'confirm');
    expect(unpaid.ok || unpaid.error.code).toBe('ORDER_AWAITING_PAYMENT');
    const paid = checkTransition(
      context({ paymentMode: 'pay_online', paymentStatus: 'paid', actor: 'system' }),
      'confirm',
    );
    expect(paid).toEqual({ ok: true, value: 'confirmed' });
  });

  it('keeps customers away from fulfilment steps', () => {
    for (const [status, action] of [
      ['placed', 'confirm'],
      ['confirmed', 'pack'],
      ['packed', 'ship'],
      ['packed', 'start_delivery'],
      ['out_for_delivery', 'deliver'],
      ['delivered', 'return'],
    ] as const) {
      const result = checkTransition(context({ status, actor: 'customer' }), action);
      expect(result.ok || result.error.code, `${status}/${action}`).toBe('FORBIDDEN');
    }
  });

  it('routes pickups through the counter and deliveries through a deliverer', () => {
    const pickup = (status: OrderStatus) => context({ status, method: 'pickup' });
    expect(checkTransition(pickup('packed'), 'deliver')).toEqual({ ok: true, value: 'delivered' });
    for (const action of ['ship', 'start_delivery'] as const) {
      const result = checkTransition(pickup('packed'), action);
      expect(result.ok || result.error.code).toBe('ORDER_WRONG_FULFILMENT');
    }
    const early = checkTransition(context({ status: 'packed' }), 'deliver');
    expect(early.ok || early.error.code).toBe('ORDER_WRONG_FULFILMENT');
    const lastMile = checkTransition(context({ status: 'shipped' }), 'start_delivery');
    expect(lastMile.ok || lastMile.error.code).toBe('ORDER_WRONG_FULFILMENT');
    expect(
      checkTransition(context({ status: 'shipped', method: 'courier' }), 'start_delivery'),
    ).toEqual({ ok: true, value: 'out_for_delivery' });
  });
});
