import {
  BranchCreated,
  CampaignActivated,
  CampaignEnded,
  CampaignPaused,
  OrganizationCreated,
  OrganizationSuspended,
  OrganizationVerified,
  ProductPublished,
  ProductUnpublished,
  ProductUpdated,
  RatingAggregateChanged,
  RewardGranted,
  SubscriptionChanged,
  VerificationDecided,
  WinnerAnnounced,
  type EventDefinition,
} from '@pravah/events';
import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { type z } from 'zod';
import { ORG_A, ORG_B, aBranch, aProfile, aSnapshot } from '../domain/testing/fixtures';
import { createMarketplaceTestKit, type MarketplaceTestKit } from '../infrastructure/test-kit';

const PRODUCT = aSnapshot().productId;
const CAMPAIGN = '90000000-0000-4000-8000-000000000001';
const UUID = (n: number) => `10000000-0000-4000-8000-00000000000${n}`;

/** reviews' announcement of a subject's aggregate (business subjects are the organization). */
function rated(
  kit: MarketplaceTestKit,
  subject: { readonly type: 'business' | 'product'; readonly id: string; readonly org?: string },
  histogram: readonly [number, number, number, number, number],
  changedAt: Date = kit.clock.now(),
) {
  const [one, two, three, four, five] = histogram;
  const count = one + two + three + four + five;
  const sum = one + 2 * two + 3 * three + 4 * four + 5 * five;
  return emit(kit, RatingAggregateChanged, {
    organizationId: subject.org ?? ORG_A,
    subjectType: subject.type,
    subjectId: subject.id,
    count,
    average: count === 0 ? null : Math.round((sum * 100) / count) / 100,
    histogram: { '1': one, '2': two, '3': three, '4': four, '5': five },
    changedAt: changedAt.toISOString(),
  });
}

function emit<N extends string, S extends z.ZodType>(
  kit: MarketplaceTestKit,
  def: EventDefinition<N, S>,
  payload: z.input<S>,
) {
  const event = def.create(payload, {
    id: kit.ids.next(),
    occurredAt: kit.clock.now(),
    organizationId: ORG_A,
  });
  return kit.bus.publish([event]).then(() => event);
}

function setup() {
  const kit = createMarketplaceTestKit();
  kit.fakes.profiles.put(aProfile());
  kit.subscribe();
  return kit;
}

describe('catalog events → public products and search documents', () => {
  it('publishes, updates and unpublishes the public copy, keeping ratings', async () => {
    const kit = setup();
    kit.fakes.productSource.put(aSnapshot());
    await emit(kit, ProductPublished, { organizationId: ORG_A, productId: PRODUCT });
    expect(kit.store.products.get(PRODUCT)?.name).toBe('Masala Chai');
    expect(kit.store.documents.get(`product:${PRODUCT}`)?.title).toBe('Masala Chai');
    expect(kit.store.directory.get(ORG_A)?.slug).toBe('chai-point');
    await rated(kit, { type: 'product', id: PRODUCT }, [0, 0, 0, 1, 0]);
    kit.fakes.productSource.put(aSnapshot({ name: 'Masala Chai Premium' }));
    await emit(kit, ProductUpdated, {
      organizationId: ORG_A,
      productId: PRODUCT,
      changedFields: ['name'],
    });
    expect(kit.store.products.get(PRODUCT)).toMatchObject({
      name: 'Masala Chai Premium',
      ratingAverage: 4,
      ratingCount: 1,
    });
    kit.fakes.productSource.put(aSnapshot({ isPublished: false }));
    await emit(kit, ProductUnpublished, { organizationId: ORG_A, productId: PRODUCT });
    expect(kit.store.products.has(PRODUCT)).toBe(false);
    expect(kit.store.documents.has(`product:${PRODUCT}`)).toBe(false);
  });

  it('removes the copy when the catalog no longer has the product, and is idempotent', async () => {
    const kit = setup();
    kit.fakes.productSource.put(aSnapshot());
    const event = await emit(kit, ProductPublished, { organizationId: ORG_A, productId: PRODUCT });
    await kit.bus.publish([event]);
    expect(
      kit.bus.reports.at(-1)?.outcomes.find((o) => o.handlerName === 'marketplace.productPublished')
        ?.status,
    ).toBe('skipped_duplicate');
    kit.fakes.productSource.remove(ORG_A, PRODUCT);
    await emit(kit, ProductUpdated, {
      organizationId: ORG_A,
      productId: PRODUCT,
      changedFields: ['status'],
    });
    expect(kit.store.products.size).toBe(0);
  });
});

describe('organization events → directory', () => {
  it('creates the row with plan flags, lists it once active and stamps verification', async () => {
    const kit = setup();
    kit.entitlements.deny('marketplace.custom_theme');
    await emit(kit, OrganizationCreated, {
      organizationId: ORG_A,
      name: 'Chai Point',
      slug: 'chai-point',
      planCode: 'pro',
      ownerUserId: UUID(3),
      categoryKeys: ['cafe'],
    });
    expect(kit.store.directory.get(ORG_A)).toMatchObject({
      priorityRank: 1,
      customThemeAllowed: false,
      isVerified: false,
    });
    await emit(kit, OrganizationVerified, {
      organizationId: ORG_A,
      verifiedAt: kit.clock.now().toISOString(),
    });
    expect(kit.store.directory.get(ORG_A)?.isVerified).toBe(true);
    kit.entitlements.deny('marketplace.priority');
    await emit(kit, SubscriptionChanged, {
      organizationId: ORG_A,
      subscriptionId: UUID(4),
      fromPlanCode: 'pro',
      toPlanCode: 'starter',
      status: 'active',
      effectiveAt: kit.clock.now().toISOString(),
      trialEndsAt: null,
      reason: 'downgrade',
    });
    expect(kit.store.directory.get(ORG_A)).toMatchObject({ priorityRank: 0, isVerified: true });
  });

  it('applies approved verification decisions only and delists suspended businesses', async () => {
    const kit = setup();
    await kit.seedBusiness(aProfile());
    await emit(kit, VerificationDecided, {
      organizationId: ORG_A,
      requestId: UUID(5),
      decision: 'rejected',
      reason: 'blurry',
      decidedBy: UUID(6),
      decidedAt: kit.clock.now().toISOString(),
    });
    expect(kit.store.directory.get(ORG_A)?.isVerified).toBe(false);
    await emit(kit, VerificationDecided, {
      organizationId: ORG_A,
      requestId: UUID(5),
      decision: 'approved',
      reason: null,
      decidedBy: UUID(6),
      decidedAt: kit.clock.now().toISOString(),
    });
    expect(kit.store.directory.get(ORG_A)?.isVerified).toBe(true);
    kit.fakes.profiles.put(aProfile({ status: 'suspended' }));
    await emit(kit, OrganizationSuspended, {
      organizationId: ORG_A,
      reason: 'fraud',
      suspendedBy: UUID(6),
      suspendedAt: kit.clock.now().toISOString(),
    });
    expect(kit.store.directory.get(ORG_A)?.isListed).toBe(false);
  });

  it('adds new branches as storefront locations', async () => {
    const kit = setup();
    await kit.seedBusiness(aProfile());
    kit.fakes.profiles.put(
      aProfile({
        branches: [aBranch(), aBranch({ id: UUID(7), name: 'Kothrud', isDefault: false })],
      }),
    );
    await emit(kit, BranchCreated, {
      organizationId: ORG_A,
      branchId: UUID(7),
      name: 'Kothrud',
      isDefault: false,
    });
    expect(kit.store.directory.get(ORG_A)?.locations.map((l) => l.name)).toEqual([
      'Main',
      'Kothrud',
    ]);
  });
});

describe('rewards and engagement events → live offers, trending, winners', () => {
  it('activates, pauses and ends live offers with the business flag and search document', async () => {
    const kit = setup();
    await kit.seedBusiness(aProfile());
    await emit(kit, CampaignActivated, {
      organizationId: ORG_A,
      campaignId: CAMPAIGN,
      name: 'Spend ₹500, win a hamper',
      templateKey: 'tiered_spend',
      startsAt: '2026-10-20T00:00:00.000Z',
      endsAt: '2026-11-20T00:00:00.000Z',
    });
    expect(kit.store.directory.get(ORG_A)?.hasLiveOffers).toBe(true);
    expect(kit.store.documents.get(`offer:${CAMPAIGN}`)?.title).toBe('Spend ₹500, win a hamper');
    await emit(kit, CampaignPaused, { organizationId: ORG_A, campaignId: CAMPAIGN });
    expect(kit.store.offers.get(asId<'CampaignId'>(CAMPAIGN))).toMatchObject({
      isActive: false,
      endReason: 'paused',
    });
    expect(kit.store.directory.get(ORG_A)?.hasLiveOffers).toBe(false);
    expect(kit.store.documents.has(`offer:${CAMPAIGN}`)).toBe(false);
    await emit(kit, CampaignActivated, {
      organizationId: ORG_A,
      campaignId: CAMPAIGN,
      name: 'Spend ₹500, win a hamper',
      templateKey: 'tiered_spend',
      startsAt: '2026-10-20T00:00:00.000Z',
      endsAt: null,
    });
    await emit(kit, CampaignEnded, {
      organizationId: ORG_A,
      campaignId: CAMPAIGN,
      reason: 'budget_exhausted',
      endedAt: kit.clock.now().toISOString(),
    });
    expect(kit.store.offers.get(asId<'CampaignId'>(CAMPAIGN))?.endReason).toBe('budget_exhausted');
  });

  it('counts each reward grant once for trending', async () => {
    const kit = setup();
    await kit.seedBusiness(aProfile());
    await emit(kit, CampaignActivated, {
      organizationId: ORG_A,
      campaignId: CAMPAIGN,
      name: 'Hot deal',
      templateKey: null,
      startsAt: '2026-10-20T00:00:00.000Z',
      endsAt: null,
    });
    const grant = {
      organizationId: ORG_A,
      campaignId: CAMPAIGN,
      ruleId: 'r1',
      customerId: UUID(8),
      sourceType: 'invoice' as const,
      sourceId: null,
      rewardType: 'voucher' as const,
      voucherId: null,
      couponId: null,
      drawEntries: null,
      drawId: null,
      points: null,
      pointsMultiplierBasisPoints: null,
      instantWinPlayId: null,
      tierKey: null,
      traceId: UUID(9),
    };
    const first = await emit(kit, RewardGranted, grant);
    await emit(kit, RewardGranted, grant);
    await kit.deps.liveOffers.recordGrant(
      ORG_A,
      asId<'CampaignId'>(CAMPAIGN),
      first.id,
      kit.clock.now(),
    );
    expect(kit.store.offers.get(asId<'CampaignId'>(CAMPAIGN))?.recentGrants).toBe(2);
    const trending = await kit.module.queries.listLiveOffers.execute(
      { trending: true },
      kit.anonymous(),
    );
    expect(trending.ok && trending.value[0]).toMatchObject({
      title: 'Hot deal',
      summary: null,
      businessSlug: 'chai-point',
    });
  });

  it('masks winner names before storing them', async () => {
    const kit = setup();
    await kit.seedBusiness(aProfile());
    kit.fakes.customerNames.set(ORG_A, asId<'CustomerId'>(UUID(8)), 'Rahul Sharma');
    await emit(kit, WinnerAnnounced, {
      organizationId: ORG_A,
      drawId: UUID(1),
      winnerId: UUID(2),
      customerId: UUID(8),
      prizeId: null,
      prizeName: 'Gold coin',
      claimDeadline: null,
    });
    const winners = await kit.module.queries.listWinners.execute(
      { slug: 'chai-point' },
      kit.anonymous(),
    );
    expect(winners.ok && winners.value).toEqual([
      expect.objectContaining({
        maskedName: 'Rahul S.',
        prizeName: 'Gold coin',
        businessSlug: 'chai-point',
      }),
    ]);
    expect(JSON.stringify(kit.store.winners.get(asId<'WinnerId'>(UUID(2))))).not.toContain(
      'Sharma',
    );
  });
});

describe('reviews events → rating aggregates', () => {
  it('copies the business aggregate onto the card, newest announcement first', async () => {
    const kit = setup();
    await kit.seedBusiness(aProfile());
    const at = (minutes: number) => new Date(kit.clock.now().getTime() + minutes * 60_000);
    await rated(kit, { type: 'business', id: ORG_A }, [0, 0, 0, 1, 1], at(0));
    expect(kit.store.directory.get(ORG_A)).toMatchObject({ ratingAverage: 4.5, ratingCount: 2 });
    // an author's edit (5 → 1 star) arrives as a new aggregate
    await rated(kit, { type: 'business', id: ORG_A }, [1, 0, 0, 1, 0], at(1));
    expect(kit.store.directory.get(ORG_A)).toMatchObject({ ratingAverage: 2.5, ratingCount: 2 });
    // a late retry of the first announcement changes nothing
    await rated(kit, { type: 'business', id: ORG_A }, [0, 0, 0, 1, 1], at(0));
    const rating = await kit.deps.ratings.businessRating(ORG_A);
    expect(rating.ok && rating.value).toMatchObject({ count: 2, averageHundredths: 250 });
    // every review deleted or hidden
    await rated(kit, { type: 'business', id: ORG_A }, [0, 0, 0, 0, 0], at(2));
    expect(kit.store.directory.get(ORG_A)).toMatchObject({ ratingAverage: 0, ratingCount: 0 });
  });

  it('derives the average from the histogram, half up to two decimals', async () => {
    const kit = setup();
    await kit.seedBusiness(aProfile());
    await rated(kit, { type: 'business', id: ORG_A }, [0, 0, 0, 7, 1]);
    // (7 × 4 + 5) / 8 = 4.125 → 4.13, as round(avg, 2) in the reviews trigger
    expect(kit.store.directory.get(ORG_A)).toMatchObject({ ratingAverage: 4.13, ratingCount: 8 });
  });

  it('keeps a product rating across unpublish and republish, and ignores other tenants', async () => {
    const kit = setup();
    await rated(kit, { type: 'product', id: PRODUCT }, [0, 0, 1, 0, 1]);
    kit.fakes.productSource.put(aSnapshot());
    await emit(kit, ProductPublished, { organizationId: ORG_A, productId: PRODUCT });
    expect(kit.store.products.get(PRODUCT)).toMatchObject({ ratingAverage: 4, ratingCount: 2 });
    kit.fakes.productSource.put(aSnapshot({ isPublished: false }));
    await emit(kit, ProductUnpublished, { organizationId: ORG_A, productId: PRODUCT });
    expect(kit.store.products.has(PRODUCT)).toBe(false);
    kit.fakes.productSource.put(aSnapshot());
    await emit(kit, ProductPublished, { organizationId: ORG_A, productId: PRODUCT });
    expect(kit.store.products.get(PRODUCT)).toMatchObject({ ratingAverage: 4, ratingCount: 2 });
    await rated(kit, { type: 'product', id: PRODUCT, org: ORG_B }, [9, 0, 0, 0, 0]);
    expect(kit.store.products.get(PRODUCT)).toMatchObject({ ratingAverage: 4, ratingCount: 2 });
  });
});
