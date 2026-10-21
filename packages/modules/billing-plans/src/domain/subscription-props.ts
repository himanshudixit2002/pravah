import { type OrganizationId } from '@pravah/kernel';
import { type BillingCycle } from './billing-cycle';
import { type SubscriptionId } from './billing-invoice';
import { type PlanCode } from './plan';
import { type SubscriptionStatus } from './subscription-status';

/** Persistent state of a subscription: one row of `subscriptions`, one per organization. */
export interface SubscriptionProps {
  readonly id: SubscriptionId;
  readonly organizationId: OrganizationId;
  readonly planCode: PlanCode;
  readonly status: SubscriptionStatus;
  readonly billingCycle: BillingCycle;
  readonly currentPeriodStart: Date;
  readonly currentPeriodEnd: Date;
  readonly trialEndsAt: Date | null;
  /** Plan that takes over at `scheduledAt` (period end for downgrades, trial end for trials). */
  readonly scheduledPlanCode: PlanCode | null;
  readonly scheduledAt: Date | null;
  readonly cancelAtPeriodEnd: boolean;
  /** While past due, entitlements continue until this instant; then the subscription expires. */
  readonly graceUntil: Date | null;
  readonly overrideReason: string | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export function isInTrial(props: SubscriptionProps): boolean {
  return props.status === 'trialing' && props.trialEndsAt !== null;
}

/**
 * A first start nothing has touched since: version 1, active on its first period, no trial, no
 * schedule, no cancellation, no dunning. Only such a row may still become the trial the sign-up flow
 * asked for when the OrganizationCreated handler started the chosen plan first.
 */
export function isUntouchedStart(props: SubscriptionProps): boolean {
  return (
    props.status === 'active' &&
    props.version === 1 &&
    props.trialEndsAt === null &&
    props.scheduledPlanCode === null &&
    !props.cancelAtPeriodEnd &&
    props.graceUntil === null
  );
}
