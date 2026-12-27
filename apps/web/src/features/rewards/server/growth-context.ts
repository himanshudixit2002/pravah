import 'server-only';
import { asId, hasPermission, type LimitStatus } from '@pravah/kernel';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { requireOrgActor, type OrgActor } from '@/server/actor';
import { getContainer, type Container } from '@/server/container';
import { GROWTH_FEATURES, type GrowthFeature, type GrowthFeatureMap } from '../model/features';

export { GROWTH_FEATURES, type GrowthFeature } from '../model/features';

/** Permissions the growth screens show or hide actions by (use cases and RLS check them again). */
export const GROWTH_PERMISSIONS = {
  campaignView: 'campaign.view',
  campaignManage: 'campaign.manage',
  campaignPublish: 'campaign.publish',
  voucherRedeem: 'voucher.redeem',
  claimReview: 'claim.review',
  drawManage: 'draw.manage',
  drawRun: 'draw.run',
  giftManage: 'gift.manage',
  loyaltyManage: 'loyalty.manage',
  reviewReply: 'review.reply',
  reportView: 'report.view',
  customerView: 'customer.view',
} as const;
export type GrowthPermission = keyof typeof GROWTH_PERMISSIONS;

export interface GrowthContext {
  readonly orgSlug: string;
  readonly actor: OrgActor;
  readonly container: Container;
  readonly organizationId: string;
  readonly timeZone: string;
  readonly currency: string;
  /** The request clock's now, as an ISO string (client components count down from it). */
  readonly now: string;
  readonly features: GrowthFeatureMap;
  readonly can: Readonly<Record<GrowthPermission, boolean>>;
  /** The plan's `active_campaigns` limit and how much of it is used. */
  readonly campaignSlots: LimitStatus;
}

/**
 * Who is looking at a growth page, loaded once per request and slug: the member (404 otherwise),
 * the plan features, the permissions and the active-campaign limit, all in parallel.
 */
export const loadGrowthContext = cache(async (orgSlug: string): Promise<GrowthContext> => {
  const [actor, container] = await Promise.all([requireOrgActor(orgSlug), getContainer()]);
  const organizationId = asId<'OrganizationId'>(actor.organization.id);
  const entitlements = container.billing.entitlements;
  const [entitled, campaignSlots] = await Promise.all([
    Promise.all(
      GROWTH_FEATURES.map(
        async (feature) => [feature, await entitlements.can(organizationId, feature)] as const,
      ),
    ),
    entitlements.limit(organizationId, 'active_campaigns'),
  ]);
  const can = Object.fromEntries(
    Object.entries(GROWTH_PERMISSIONS).map(([key, permission]) => [
      key,
      hasPermission(actor.ctx, permission),
    ]),
  ) as Record<GrowthPermission, boolean>;
  return {
    orgSlug,
    actor,
    container,
    organizationId: actor.organization.id,
    timeZone: actor.organization.timezone,
    currency: actor.organization.currency,
    now: container.platform.clock.now().toISOString(),
    features: Object.fromEntries(entitled) as Record<GrowthFeature, boolean>,
    can,
    campaignSlots,
  };
});

/**
 * The growth context of a page whose readers need `permission`: members without it get a 404, like
 * the registry catch-all, so a page never reveals that the section exists for them.
 */
export async function requireGrowthPage(
  orgSlug: string,
  permission: GrowthPermission,
): Promise<GrowthContext> {
  const context = await loadGrowthContext(orgSlug);
  if (!context.can[permission]) notFound();
  return context;
}
