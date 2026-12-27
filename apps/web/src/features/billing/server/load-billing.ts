import 'server-only';
import { type BillingInvoiceDto, type SubscriptionViewDto } from '@pravah/billing-plans';
import { hasPermission, ok } from '@pravah/kernel';
import { combine, requireOrgPermission } from '@/features/company/shared/server';
import { getPublicPlans, tenantQuery } from '@/server/query';
import { type BillingViewProps } from '../components/billing-view';

/** A new organization may not have a subscription row yet: it runs on the free plan meanwhile. */
const NO_SUBSCRIPTION = 'BILLING_SUBSCRIPTION_NOT_FOUND';

export interface BillingPageData extends Omit<BillingViewProps, 'requestedPlan'> {
  readonly invoices: readonly BillingInvoiceDto[];
}

/**
 * The billing page (`billing.manage`): subscription view, usage meters, public plans and the
 * platform invoices, read in parallel.
 */
export async function loadBillingPage(orgSlug: string): Promise<BillingPageData> {
  const actor = await requireOrgPermission(orgSlug, 'billing.manage');
  const [data, plans] = await Promise.all([
    tenantQuery(orgSlug, async ({ container, ctx }) => {
      const { billing } = container;
      const [subscription, usage, invoices] = await Promise.all([
        billing.getSubscription.execute({}, ctx),
        billing.getUsageSummary.execute({}, ctx),
        billing.listBillingInvoices.execute({ limit: 25 }, ctx),
      ]);
      const view =
        subscription.ok || subscription.error.code !== NO_SUBSCRIPTION
          ? subscription
          : ok<SubscriptionViewDto | null>(null);
      return combine({ view, usage, invoices });
    }),
    getPublicPlans(),
  ]);
  return {
    orgSlug,
    view: data.view,
    usage: data.usage,
    plans,
    invoices: data.invoices,
    canManage: hasPermission(actor.ctx, 'billing.manage'),
    timeZone: actor.organization.timezone,
  };
}
