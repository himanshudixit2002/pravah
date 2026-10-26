import { ProductPublished } from '@pravah/events';
import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { ORG_A, ORG_B, aProfile, aSnapshot, anOffer } from '../domain/testing/fixtures';
import { createMarketplaceTestKit } from '../infrastructure/test-kit';

const MANAGE = ['storefront.manage'];

async function setup() {
  const kit = createMarketplaceTestKit();
  await kit.seedBusiness(aProfile());
  await kit.seedBusiness(
    aProfile({ organizationId: ORG_B, slug: 'other-shop', displayName: 'Other Shop' }),
  );
  return kit;
}

describe('UpdateStorefront', () => {
  it('saves settings, bumps the version and refreshes the listing', async () => {
    const kit = await setup();
    const result = await kit.module.useCases.updateStorefront.execute(
      {
        expectedVersion: 0,
        story: 'Masala chai since 1998',
        hero: {
          title: 'Chai Point',
          subtitle: 'Best chai in Pune',
          imageFileId: null,
          ctaLabel: null,
        },
        orderingMode: 'pay_online',
        delivery: {
          pickup: true,
          homeDelivery: true,
          deliveryFee: { amount: '4000', currency: 'INR' },
          minimumOrder: { amount: '20000', currency: 'INR' },
          freeDeliveryAbove: null,
          estimatedMinutes: 40,
        },
        serviceAreas: [{ kind: 'pincode', value: '411001' }],
      },
      kit.member(ORG_A, MANAGE),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      version: 1,
      orderingMode: 'pay_online',
      story: 'Masala chai since 1998',
    });
    expect(result.value.delivery.deliveryFee).toEqual({ amount: '4000', currency: 'INR' });
    expect(result.value.plan).toEqual({ customThemeAllowed: true, priorityPlacement: true });
    const entry = kit.store.directory.get(ORG_A);
    expect(entry).toMatchObject({
      tagline: 'Best chai in Pune',
      orderingMode: 'pay_online',
      priorityRank: 1,
    });
    const stale = await kit.module.useCases.updateStorefront.execute(
      { expectedVersion: 0 },
      kit.member(ORG_A, MANAGE),
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });

  it('needs storefront.manage and an organization', async () => {
    const kit = await setup();
    const viewer = await kit.module.useCases.updateStorefront.execute(
      { expectedVersion: 0 },
      kit.member(ORG_A, ['product.view']),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    const anonymous = await kit.module.useCases.updateStorefront.execute(
      { expectedVersion: 0 },
      kit.anonymous(),
    );
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
  });

  it('gates non-default presets on marketplace.custom_theme', async () => {
    const kit = await setup();
    kit.entitlements.deny('marketplace.custom_theme');
    const denied = await kit.module.useCases.updateStorefront.execute(
      { expectedVersion: 0, themePreset: 'festive' },
      kit.member(ORG_A, MANAGE),
    );
    expect(!denied.ok && denied.error.code).toBe('FEATURE_NOT_IN_PLAN');
    const calm = await kit.module.useCases.updateStorefront.execute(
      { expectedVersion: 0, themePreset: 'calm' },
      kit.member(ORG_A, MANAGE),
    );
    expect(calm.ok).toBe(true);
    kit.entitlements.allow('marketplace.custom_theme');
    const festive = await kit.module.useCases.updateStorefront.execute(
      { expectedVersion: 1, themePreset: 'festive' },
      kit.member(ORG_A, MANAGE),
    );
    expect(festive.ok && festive.value.themePreset).toBe('festive');
    expect(kit.store.directory.get(ORG_A)?.themePreset).toBe('festive');
  });

  it('rejects invalid settings and invalid money', async () => {
    const kit = await setup();
    const badHours = await kit.module.useCases.updateStorefront.execute(
      { expectedVersion: 0, hours: { mon: [{ open: '10:00', close: '10:00' }] } },
      kit.member(ORG_A, MANAGE),
    );
    expect(!badHours.ok && badHours.error.code).toBe('MARKETPLACE_INVALID_HOURS');
    const badMoney = await kit.module.useCases.updateStorefront.execute(
      {
        expectedVersion: 0,
        delivery: {
          pickup: true,
          homeDelivery: false,
          deliveryFee: { amount: '100', currency: 'XYZ' },
          minimumOrder: { amount: '0', currency: 'INR' },
          freeDeliveryAbove: null,
          estimatedMinutes: null,
        },
      },
      kit.member(ORG_A, MANAGE),
    );
    expect(!badMoney.ok && badMoney.error.code).toBe('VALIDATION_FAILED');
    const badShape = await kit.module.useCases.updateStorefront.execute(
      { expectedVersion: -1 },
      kit.member(ORG_A, MANAGE),
    );
    expect(!badShape.ok && badShape.error.code).toBe('VALIDATION_FAILED');
  });

  it('unpublishing takes the business off the marketplace', async () => {
    const kit = await setup();
    await kit.module.useCases.updateStorefront.execute(
      { expectedVersion: 0, isPublished: false },
      kit.member(ORG_A, MANAGE),
    );
    expect(kit.store.directory.get(ORG_A)?.isListed).toBe(false);
    const page = await kit.module.queries.getStorefrontPublic.execute(
      { slug: 'chai-point' },
      kit.anonymous(),
    );
    expect(!page.ok && page.error.code).toBe('MARKETPLACE_BUSINESS_NOT_FOUND');
  });
});

describe('GetStorefront (editor)', () => {
  it('returns free defaults before the first save', async () => {
    const kit = await setup();
    kit.entitlements.deny('marketplace.priority');
    const result = await kit.module.queries.getStorefront.execute({}, kit.member(ORG_A, []));
    expect(result.ok && result.value).toMatchObject({
      version: 0,
      updatedAt: null,
      themePreset: 'calm',
      plan: { customThemeAllowed: true, priorityPlacement: false },
    });
    const anonymous = await kit.module.queries.getStorefront.execute({}, kit.anonymous());
    expect(anonymous.ok).toBe(false);
  });
});

describe('GetStorefrontPublic', () => {
  it('assembles the page with open-now in IST, products, offers, announcements and follow state', async () => {
    const kit = await setup();
    kit.fakes.productSource.put(aSnapshot({ isFeatured: true }));
    kit.subscribe();
    await kit.bus.publish([
      ProductPublished.create(
        { organizationId: ORG_A, productId: aSnapshot().productId },
        { id: kit.ids.next(), occurredAt: kit.clock.now(), organizationId: ORG_A },
      ),
    ]);
    await kit.deps.liveOffers.activate(anOffer());
    await kit.module.useCases.followBusiness.execute({ organizationId: ORG_A }, kit.customer());
    const page = await kit.module.queries.getStorefrontPublic.execute(
      { slug: 'chai-point' },
      kit.customer(),
    );
    expect(page.ok).toBe(true);
    if (!page.ok) return;
    expect(page.value.business).toMatchObject({
      displayName: 'Chai Point',
      isOpenNow: true,
      followerCount: 1,
    });
    expect(page.value.business.todayHours).toEqual([{ open: '09:00', close: '21:00' }]);
    expect(page.value.products.map((p) => p.path)).toEqual(['/b/chai-point/p/masala-chai']);
    expect(page.value.products[0]?.price).toEqual(Money.of(2000, 'INR').toJSON());
    expect(page.value.offers).toHaveLength(1);
    expect(page.value.following).toBe(true);
    const anonymous = await kit.module.queries.getStorefrontPublic.execute(
      { slug: 'chai-point' },
      kit.anonymous(),
    );
    expect(anonymous.ok && anonymous.value.following).toBeNull();
  });

  it('is not found for unknown or unlisted slugs', async () => {
    const kit = await setup();
    await kit.seedBusiness(
      aProfile({
        organizationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' as typeof ORG_A,
        slug: 'still-onboarding',
        status: 'onboarding',
      }),
    );
    for (const slug of ['nope', 'still-onboarding']) {
      const result = await kit.module.queries.getStorefrontPublic.execute(
        { slug },
        kit.anonymous(),
      );
      expect(!result.ok && result.error.code).toBe('MARKETPLACE_BUSINESS_NOT_FOUND');
    }
  });
});
