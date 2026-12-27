import { type Money, type OrganizationId } from '@pravah/kernel';
import { type GatewayProvider, type GatewaySubscriptionStatus } from './constants';
import { type BillingSubscriptionId, type GatewaySubscriptionId } from './ids';

/**
 * Autopay for platform billing (`gateway_subscriptions`): a gateway subscription that charges the
 * organization's plan every cycle. Its charges arrive as `subscription.charged` webhooks and become
 * platform-billing payments that billing-plans settles; `pending`/`halted` are dunning signals.
 */
export interface GatewaySubscription {
  readonly id: GatewaySubscriptionId;
  readonly organizationId: OrganizationId;
  readonly billingSubscriptionId: BillingSubscriptionId;
  readonly provider: GatewayProvider;
  readonly gatewaySubscriptionId: string;
  readonly gatewayPlanId: string;
  /** One cycle's charge (plan price with GST); failed charges are recorded at this amount. */
  readonly amount: Money;
  readonly status: GatewaySubscriptionStatus;
  readonly shortUrl: string | null;
  readonly currentStart: Date | null;
  readonly currentEnd: Date | null;
  readonly cancelledAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** A mandate that still charges (or will once the customer authenticates it). */
export function isAutopayLive(status: GatewaySubscriptionStatus): boolean {
  return status !== 'cancelled' && status !== 'completed' && status !== 'halted';
}
