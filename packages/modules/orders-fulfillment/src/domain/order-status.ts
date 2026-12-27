import { CommonErrors, err, type DomainError, type Result } from '@pravah/kernel';
import { OrderErrors } from './errors';
import { defineStateMachine } from './state-machine';
import {
  type ActorKind,
  type FulfilmentMethod,
  type OrderAction,
  type OrderStatus,
  type PaymentMode,
  type PaymentStatus,
} from './types';

/**
 * The order lifecycle. `app.orders_transition_allowed` in the migration holds the same pairs, so a
 * bypassed client meets the same table; `order-status.test.ts` checks every (from, to) pair.
 *
 * - pickup: placed → confirmed → packed (ready at the counter) → delivered (handed over);
 * - courier: … → packed → shipped → (out_for_delivery, the courier's last mile) → delivered;
 * - own staff: … → packed → out_for_delivery → delivered;
 * - cancelled until shipped (who may cancel when: `CANCELLABLE_BY`), returned only after delivery.
 */
export const orderStatusMachine = defineStateMachine<OrderStatus, OrderAction>({
  placed: { confirm: 'confirmed', cancel: 'cancelled' },
  confirmed: { pack: 'packed', cancel: 'cancelled' },
  packed: {
    ship: 'shipped',
    start_delivery: 'out_for_delivery',
    deliver: 'delivered',
    cancel: 'cancelled',
  },
  shipped: { start_delivery: 'out_for_delivery', deliver: 'delivered' },
  out_for_delivery: { deliver: 'delivered' },
  delivered: { return: 'returned' },
  cancelled: {},
  returned: {},
});

/**
 * Cancel rules from the brief: a customer may cancel until the order is packed, the business until
 * it is shipped, and the worker (unpaid or failed online payments) only before confirmation.
 */
export const CANCELLABLE_BY: Readonly<Record<ActorKind, readonly OrderStatus[]>> = {
  customer: ['placed', 'confirmed'],
  business: ['placed', 'confirmed', 'packed'],
  system: ['placed'],
};

export function canCancel(status: OrderStatus, actor: ActorKind): boolean {
  return CANCELLABLE_BY[actor].includes(status);
}

/** Statuses in which the business still has to act (dashboards, "open orders"). */
export const OPEN_STATUSES: readonly OrderStatus[] = [
  'placed',
  'confirmed',
  'packed',
  'shipped',
  'out_for_delivery',
];

export function isOpen(status: OrderStatus): boolean {
  return OPEN_STATUSES.includes(status);
}

export interface TransitionContext {
  readonly status: OrderStatus;
  readonly method: FulfilmentMethod;
  readonly paymentMode: PaymentMode;
  readonly paymentStatus: PaymentStatus;
  readonly actor: ActorKind;
}

/**
 * The table plus the rules that depend on more than the status: who may cancel, which steps a
 * fulfilment method takes, and that an online-payment order is confirmed only once paid.
 */
export function checkTransition(
  context: TransitionContext,
  action: OrderAction,
): Result<OrderStatus, DomainError> {
  const next = orderStatusMachine.transition(context.status, action);
  if (!next.ok) return next;
  const { status, method, actor } = context;
  switch (action) {
    case 'confirm':
      if (context.paymentMode === 'pay_online' && context.paymentStatus !== 'paid') {
        return err(OrderErrors.AwaitingPayment());
      }
      return actor === 'customer' ? forbiddenFor(actor, action) : next;
    case 'cancel':
      return canCancel(status, actor) ? next : err(OrderErrors.CancelNotAllowed({ status, actor }));
    case 'ship':
      // Handing a delivery order to a courier; pickup orders never leave the counter.
      return method === 'pickup' ? wrongMethod(method, action) : businessOnly(actor, action, next);
    case 'start_delivery':
      if (method === 'pickup') return wrongMethod(method, action);
      // From shipped this records the courier's last mile, so only courier orders take it.
      if (status === 'shipped' && method !== 'courier') return wrongMethod(method, action);
      return businessOnly(actor, action, next);
    case 'deliver':
      // From packed only a pickup is handed over; a delivery goes out first.
      if (status === 'packed' && method !== 'pickup') return wrongMethod(method, action);
      return businessOnly(actor, action, next);
    case 'pack':
    case 'return':
      return businessOnly(actor, action, next);
  }
}

function businessOnly(
  actor: ActorKind,
  action: OrderAction,
  next: Result<OrderStatus, DomainError>,
): Result<OrderStatus, DomainError> {
  return actor === 'customer' ? forbiddenFor(actor, action) : next;
}

function forbiddenFor(actor: ActorKind, action: OrderAction): Result<OrderStatus, DomainError> {
  return err(CommonErrors.Forbidden({ actor, action }));
}

function wrongMethod(
  method: FulfilmentMethod,
  action: OrderAction,
): Result<OrderStatus, DomainError> {
  return err(OrderErrors.WrongFulfilment({ method, action }));
}

/** The action that leads from one status to another, if any (used by the SQL mirror tests). */
export function actionFor(from: OrderStatus, to: OrderStatus): OrderAction | null {
  const entries = Object.entries(orderStatusMachine.table[from]) as [OrderAction, OrderStatus][];
  const hit = entries.find(([, target]) => target === to);
  return hit === undefined ? null : hit[0];
}
