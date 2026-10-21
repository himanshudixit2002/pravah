import { type EventPayload } from '@pravah/events';
import { type UserId } from '@pravah/kernel';
import { type PlanCode } from './plan';
import { type SubscriptionProps } from './subscription-props';

/** Rows of `subscription_events`: the audit trail of everything that happened to a subscription. */
export const SUBSCRIPTION_CHANGE_TYPES = [
  'started',
  'trial_started',
  'upgraded',
  'downgrade_scheduled',
  'schedule_cleared',
  'downgraded',
  'trial_plan_scheduled',
  'trial_converted',
  'renewed',
  'trial_ended',
  'cancel_scheduled',
  'cancelled',
  'past_due',
  'recovered',
  'expired',
  'admin_override',
] as const;
export type SubscriptionChangeType = (typeof SUBSCRIPTION_CHANGE_TYPES)[number];

/** Mirrors the `reason` enum of the `SubscriptionChanged` event. */
export type SubscriptionChangeReason = EventPayload<'SubscriptionChanged'>['reason'];

interface ChangeMeta {
  readonly reason: SubscriptionChangeReason;
  /** True when entitlements (plan or status) changed, so a `SubscriptionChanged` event is published. */
  readonly notifies: boolean;
}

export const SUBSCRIPTION_CHANGE_META: Readonly<Record<SubscriptionChangeType, ChangeMeta>> = {
  started: { reason: 'registration', notifies: true },
  trial_started: { reason: 'registration', notifies: true },
  upgraded: { reason: 'upgrade', notifies: true },
  downgrade_scheduled: { reason: 'downgrade', notifies: false },
  schedule_cleared: { reason: 'downgrade', notifies: false },
  downgraded: { reason: 'downgrade', notifies: true },
  trial_plan_scheduled: { reason: 'trial_ended', notifies: false },
  trial_converted: { reason: 'trial_ended', notifies: true },
  renewed: { reason: 'renewal', notifies: true },
  trial_ended: { reason: 'trial_ended', notifies: true },
  cancel_scheduled: { reason: 'cancellation', notifies: false },
  cancelled: { reason: 'cancellation', notifies: true },
  past_due: { reason: 'payment_failed', notifies: true },
  recovered: { reason: 'renewal', notifies: true },
  expired: { reason: 'payment_failed', notifies: true },
  admin_override: { reason: 'admin_override', notifies: true },
};

export interface SubscriptionChange {
  readonly type: SubscriptionChangeType;
  readonly reason: SubscriptionChangeReason;
  readonly fromPlanCode: PlanCode | null;
  readonly toPlanCode: PlanCode;
  /** Net proration charged for this change, in minor units; 0 when none. */
  readonly prorationMinor: bigint;
  readonly at: Date;
  readonly actorId: UserId | null;
  readonly notifies: boolean;
}

export function makeChange(
  type: SubscriptionChangeType,
  input: {
    readonly fromPlanCode: PlanCode | null;
    readonly toPlanCode: PlanCode;
    readonly at: Date;
    readonly actorId: UserId | null;
    readonly prorationMinor?: bigint;
  },
): SubscriptionChange {
  const meta = SUBSCRIPTION_CHANGE_META[type];
  return {
    type,
    reason: meta.reason,
    notifies: meta.notifies,
    fromPlanCode: input.fromPlanCode,
    toPlanCode: input.toPlanCode,
    prorationMinor: input.prorationMinor ?? 0n,
    at: input.at,
    actorId: input.actorId,
  };
}

/** The `SubscriptionChanged` payload for a change, built from the state after the change. */
export function subscriptionChangedPayload(
  after: SubscriptionProps,
  change: SubscriptionChange,
): EventPayload<'SubscriptionChanged'> {
  return {
    organizationId: after.organizationId,
    subscriptionId: after.id,
    fromPlanCode: change.fromPlanCode,
    toPlanCode: change.toPlanCode,
    status: after.status,
    effectiveAt: change.at.toISOString(),
    trialEndsAt: after.trialEndsAt?.toISOString() ?? null,
    reason: change.reason,
  };
}
