import { Money, asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { toPublicProduct } from '../domain/public-product';
import { productDocument } from '../domain/search-document';
import { tickerEntry } from '../domain/winner-ticker';
import {
  FILE_1,
  FILE_2,
  MUMBAI,
  ORG_A,
  ORG_B,
  PUNE,
  aBranch,
  aProfile,
  aSnapshot,
  anOffer,
} from '../domain/testing/fixtures';
import { KIT_CUSTOMER, createMarketplaceTestKit } from '../infrastructure/test-kit';

async function setup() {
  const kit = createMarketplaceTestKit();
  await kit.seedBusiness(aProfile({ verified: true }));
  await kit.seedBusiness(
    aProfile({
      organizationId: ORG_B,
      slug: 'mumbai-meds',
      displayName: 'Mumbai Meds',
      categoryKeys: ['pharmacy'],
      joinedAt: new Date('2026-10-20T00:00:00.000Z'),
      branches: [aBranch({ latitude: MUMBAI.latitude, longitude: MUMBAI.longitude })],
    }),
  );
  const product = toPublicProduct(aSnapshot(), { average: 4.8, count: 5 }, kit.clock.now());
  if (product === null) throw new Error('fixture');
  await kit.deps.products.upsert(product);
  await kit.deps.search.index(
    productDocument(product, kit.store.directory.get(ORG_A) ?? null, kit.clock.now()),
  );
  await kit.deps.liveOffers.activate(anOffer());
  await kit.deps.winners.record(
    tickerEntry(
      {
        organizationId: ORG_A,
        drawId: 'd1',
        winnerId: '20000000-0000-4000-8000-000000000001',
        prizeName: 'Hamper',
      },
      'Priya Mehta',
      kit.clock.now(),
    ),
  );
  return kit;
}

describe('GetHomeFeed', () => {
  it('fills the public sections and nearby businesses from a location', async () => {
    const kit = await setup();
    await kit.module.useCases.setFeaturedBusiness.execute(
      { organizationId: ORG_B, featured: true },
      kit.platformAdmin(),
    );
    const feed = await kit.module.queries.getHomeFeed.execute(
      { latitude: PUNE.latitude, longitude: PUNE.longitude },
      kit.anonymous(),
    );
    expect(feed.ok).toBe(true);
    if (!feed.ok) return;
    expect(feed.value.featured[0]?.slug).toBe('mumbai-meds');
    expect(feed.value.newlyJoined[0]?.slug).toBe('mumbai-meds');
    expect(feed.value.nearby.map((b) => b.slug)).toEqual(['chai-point']);
    expect(feed.value.liveCampaigns[0]).toMatchObject({ businessSlug: 'chai-point', isLive: true });
    expect(feed.value.trendingOffers).toHaveLength(1);
    expect(feed.value.recentWinners[0]).toMatchObject({
      maskedName: 'Priya M.',
      businessName: 'Chai Point',
    });
    expect(feed.value.categories.find((c) => c.key === 'food_beverage')?.businessCount).toBe(1);
    expect(feed.value.personal).toBeNull();
  });

  it('falls back to the city and adds personal sections for a signed-in customer', async () => {
    const kit = await setup();
    await kit.module.useCases.followBusiness.execute({ organizationId: ORG_A }, kit.customer());
    kit.fakes.wallet.set(KIT_CUSTOMER, [
      {
        voucherId: 'v1',
        organizationId: ORG_A,
        businessName: 'Chai Point',
        title: '₹50 off',
        value: Money.of(5000, 'INR'),
        expiresAt: new Date('2026-10-28T00:00:00.000Z'),
      },
      {
        voucherId: 'v0',
        organizationId: ORG_A,
        businessName: 'Chai Point',
        title: 'Expired',
        value: null,
        expiresAt: new Date('2026-10-01T00:00:00.000Z'),
      },
    ]);
    kit.fakes.draws.set(KIT_CUSTOMER, [
      {
        drawId: 'dr1',
        organizationId: ORG_A,
        businessName: 'Chai Point',
        name: 'Diwali draw',
        scheduledAt: new Date('2026-11-08T12:00:00.000Z'),
        entries: 3,
      },
    ]);
    const feed = await kit.module.queries.getHomeFeed.execute({ city: 'Pune' }, kit.customer());
    // both fixture branches are in Pune; equal ratings fall back to the id order
    expect(feed.ok && feed.value.nearby.map((b) => b.slug)).toEqual(['chai-point', 'mumbai-meds']);
    expect(feed.ok && feed.value.personal).toMatchObject({
      following: [expect.objectContaining({ slug: 'chai-point' })],
      expiringVouchers: [
        expect.objectContaining({ voucherId: 'v1', value: { amount: '5000', currency: 'INR' } }),
      ],
      upcomingDraws: [expect.objectContaining({ drawId: 'dr1', entries: 3 })],
    });
  });
});

describe('public pages', () => {
  it('serves product and offer pages and lists a business products', async () => {
    const kit = await setup();
    const product = await kit.module.queries.getProductPublic.execute(
      { slug: 'chai-point', productSlug: 'masala-chai' },
      kit.anonymous(),
    );
    expect(product.ok && product.value.product).toMatchObject({
      name: 'Masala Chai',
      rating: { average: 4.8, count: 5 },
    });
    const missing = await kit.module.queries.getProductPublic.execute(
      { slug: 'chai-point', productSlug: 'nope' },
      kit.anonymous(),
    );
    expect(!missing.ok && missing.error.code).toBe('MARKETPLACE_PRODUCT_NOT_FOUND');
    const offer = await kit.module.queries.getOfferPublic.execute(
      { slug: 'chai-point', campaignId: anOffer().campaignId },
      kit.anonymous(),
    );
    expect(offer.ok && offer.value.offer).toMatchObject({
      isLive: true,
      path: `/b/chai-point/offers/${anOffer().campaignId}`,
    });
    const wrongBusiness = await kit.module.queries.getOfferPublic.execute(
      { slug: 'mumbai-meds', campaignId: anOffer().campaignId },
      kit.anonymous(),
    );
    expect(!wrongBusiness.ok && wrongBusiness.error.code).toBe('MARKETPLACE_OFFER_NOT_FOUND');
    const list = await kit.module.queries.listBusinessProducts.execute(
      { slug: 'chai-point' },
      kit.anonymous(),
    );
    expect(list.ok && list.value.items.map((p) => p.slug)).toEqual(['masala-chai']);
  });
});

describe('SEO data', () => {
  it('builds LocalBusiness + BreadcrumbList for a storefront with resolved image URLs', async () => {
    const kit = await setup();
    await kit.module.useCases.updateStorefront.execute(
      {
        expectedVersion: 0,
        galleryFileIds: [FILE_2],
        social: { instagram: 'https://instagram.com/chaipoint' },
        seo: { title: null, description: 'The chai place', keywords: [], ogImageFileId: null },
      },
      kit.member(ORG_A, ['storefront.manage']),
    );
    const docs = await kit.module.queries.buildJsonLd.execute(
      { page: 'storefront', slug: 'chai-point' },
      kit.anonymous(),
    );
    expect(docs.ok).toBe(true);
    if (!docs.ok) return;
    const [business, crumbs] = docs.value;
    expect(business).toMatchObject({
      '@type': 'CafeOrCoffeeShop',
      url: 'http://localhost:3000/b/chai-point',
      description: 'The chai place',
      logo: `https://files.pravah.test/public/${FILE_1}`,
      image: [`https://files.pravah.test/public/${FILE_2}`],
      address: { addressLocality: 'Pune', streetAddress: 'MG Road' },
      sameAs: ['https://instagram.com/chaipoint'],
    });
    expect(crumbs).toMatchObject({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { name: 'Home' },
        { name: 'Food & beverage' },
        { name: 'Café' },
        { name: 'Chai Point' },
      ],
    });
  });

  it('builds Product, Offer and category documents and refuses unknown pages', async () => {
    const kit = await setup();
    kit.fakes.files.markPrivate(FILE_2);
    const product = await kit.module.queries.buildJsonLd.execute(
      { page: 'product', slug: 'chai-point', productSlug: 'masala-chai' },
      kit.anonymous(),
    );
    expect(product.ok && product.value[0]).toMatchObject({
      '@type': 'Product',
      image: [`https://files.pravah.test/public/${FILE_1}`],
      offers: { price: '20.00', priceCurrency: 'INR' },
      aggregateRating: { ratingValue: 4.8, reviewCount: 5 },
    });
    const offer = await kit.module.queries.buildJsonLd.execute(
      { page: 'offer', slug: 'chai-point', campaignId: anOffer().campaignId },
      kit.anonymous(),
    );
    expect(offer.ok && offer.value[0]).toMatchObject({
      '@type': 'Offer',
      name: 'Spend ₹500, win a hamper',
    });
    const category = await kit.module.queries.buildJsonLd.execute(
      { page: 'category', categoryKey: 'cafe' },
      kit.anonymous(),
    );
    expect(category.ok && category.value[0]).toMatchObject({ '@type': 'BreadcrumbList' });
    const missing = await kit.module.queries.buildJsonLd.execute(
      { page: 'storefront', slug: 'nope' },
      kit.anonymous(),
    );
    expect(!missing.ok && missing.error.code).toBe('MARKETPLACE_BUSINESS_NOT_FOUND');
  });

  it('lists sitemap sections with absolute URLs and keyset pages', async () => {
    const kit = await setup();
    const statics = await kit.module.queries.listSitemapEntries.execute(
      { section: 'static' },
      kit.anonymous(),
    );
    expect(statics.ok && statics.value.entries[0]).toMatchObject({
      path: '/',
      url: 'http://localhost:3000/',
    });
    const businesses = await kit.module.queries.listSitemapEntries.execute(
      { section: 'businesses', limit: 1 },
      kit.anonymous(),
    );
    expect(businesses.ok && businesses.value.entries).toHaveLength(2);
    expect(businesses.ok && businesses.value.nextCursor).not.toBeNull();
    const products = await kit.module.queries.listSitemapEntries.execute(
      { section: 'products' },
      kit.anonymous(),
    );
    expect(products.ok && products.value.entries.map((e) => e.path)).toEqual([
      '/b/chai-point/p/masala-chai',
    ]);
    const offers = await kit.module.queries.listSitemapEntries.execute(
      { section: 'offers' },
      kit.anonymous(),
    );
    expect(offers.ok && offers.value.entries).toHaveLength(1);
    const categories = await kit.module.queries.listSitemapEntries.execute(
      { section: 'categories' },
      kit.anonymous(),
    );
    expect(categories.ok && categories.value.entries.length).toBeGreaterThan(10);
  });

  it('returns Open Graph data for storefronts, products and offers', async () => {
    const kit = await setup();
    const store = await kit.module.queries.getOgImageData.execute(
      { kind: 'storefront', slug: 'chai-point' },
      kit.anonymous(),
    );
    expect(store.ok && store.value).toMatchObject({
      kind: 'storefront',
      title: 'Chai Point',
      badges: [{ kind: 'verified' }, { kind: 'offers' }],
    });
    const product = await kit.module.queries.getOgImageData.execute(
      { kind: 'product', slug: 'chai-point', productSlug: 'masala-chai' },
      kit.anonymous(),
    );
    expect(product.ok && product.value.badges[0]).toEqual({
      kind: 'price',
      price: '₹20',
      mrp: '₹25',
    });
    const offer = await kit.module.queries.getOgImageData.execute(
      { kind: 'offer', slug: 'chai-point', campaignId: anOffer().campaignId },
      kit.anonymous(),
    );
    expect(offer.ok && offer.value.kind).toBe('offer');
    const nope = await kit.module.queries.getOgImageData.execute(
      {
        kind: 'offer',
        slug: 'chai-point',
        campaignId: asId('90000000-0000-4000-8000-000000000099'),
      },
      kit.anonymous(),
    );
    expect(!nope.ok && nope.error.code).toBe('MARKETPLACE_OFFER_NOT_FOUND');
  });
});
