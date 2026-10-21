import { CommonErrors, err, ok, type DomainError, type Result } from '@pravah/kernel';

export const SUBSCRIPTION_STATUSES = [
  'trialing',
  'active',
  'past_due',
  'cancelled',
  'expired',
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/** Events that move a subscription between statuses. Plan changes do not change the status. */
export const SUBSCRIPTION_TRANSITION_EVENTS = [
  'trial_end',
  'payment_failed',
  'payment_recovered',
  'cancel',
  'expire',
  'reactivate',
] as const;
export type SubscriptionTransitionEvent = (typeof SUBSCRIPTION_TRANSITION_EVENTS)[number];

/**
 * The status machine, mirrored by `billing_transition` in SQL:
 *   trialing  -> active (trial_end) | cancelled (cancel)
 *   active    -> past_due (payment_failed) | cancelled (cancel)
 *   past_due  -> active (payment_recovered) | expired (expire) | cancelled (cancel)
 *   cancelled -> active (reactivate)
 *   expired   -> active (reactivate)
 */
export const SUBSCRIPTION_TRANSITIONS: Readonly<
  Record<
    SubscriptionStatus,
    Readonly<Partial<Record<SubscriptionTransitionEvent, SubscriptionStatus>>>
  >
> = {
  trialing: { trial_end: 'active', cancel: 'cancelled' },
  active: { payment_failed: 'past_due', cancel: 'cancelled' },
  past_due: { payment_recovered: 'active', expire: 'expired', cancel: 'cancelled' },
  cancelled: { reactivate: 'active' },
  expired: { reactivate: 'active' },
};

export function isSubscriptionStatus(value: unknown): value is SubscriptionStatus {
  return (SUBSCRIPTION_STATUSES as readonly unknown[]).includes(value);
}

export function canTransition(
  from: SubscriptionStatus,
  event: SubscriptionTransitionEvent,
): boolean {
  return SUBSCRIPTION_TRANSITIONS[from][event] !== undefined;
}

export function transition(
  from: SubscriptionStatus,
  event: SubscriptionTransitionEvent,
): Result<SubscriptionStatus, DomainError> {
  const to = SUBSCRIPTION_TRANSITIONS[from][event];
  return to === undefined
    ? err(CommonErrors.InvalidStateTransition({ from, event, aggregate: 'subscription' }))
    : ok(to);
}

/** Cancelled and expired subscriptions only leave through `reactivate` (a new StartSubscription). */
export function isTerminalStatus(status: SubscriptionStatus): boolean {
  return status === 'cancelled' || status === 'expired';
}

/** Statuses under which the organization keeps its plan's entitlements (past_due only within grace). */
export function isEntitledStatus(status: SubscriptionStatus): boolean {
  return status === 'trialing' || status === 'active' || status === 'past_due';
}
