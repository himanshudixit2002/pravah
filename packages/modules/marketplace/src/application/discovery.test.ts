import { asId, type OrganizationId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { productDocument } from '../domain/search-document';
import { toPublicProduct } from '../domain/public-product';
import {
  MUMBAI,
  ORG_A,
  ORG_B,
  PUNE,
  aBranch,
  aProfile,
  aSnapshot,
} from '../domain/testing/fixtures';
import { createMarketplaceTestKit } from '../infrastructure/test-kit';

const ORG_C = asId<'OrganizationId'>('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
const ORG_D = asId<'OrganizationId'>('dddddddd-dddd-4ddd-8ddd-dddddddddddd');

async function setup() {
  const kit = createMarketplaceTestKit();
  await kit.seedBusiness(aProfile());
  await kit.seedBusiness(
    aProfile({
      organizationId: ORG_B,
      slug: 'mumbai-meds',
      displayName: 'Mumbai Meds',
      story: 'Medicines and wellness',
      categoryKeys: ['pharmacy'],
      verified: true,
      joinedAt: new Date('2026-09-01T00:00:00.000Z'),
      branches: [
        aBranch({
          latitude: MUMBAI.latitude,
          longitude: MUMBAI.longitude,
          address: { ...aBranch().address, city: 'Mumbai' },
        }),
      ],
    }),
  );
  await kit.seedBusiness(
    aProfile({
      organizationId: ORG_C,
      slug: 'sweet-tooth',
      displayName: 'Sweet Tooth',
      story: 'Fresh mithai every morning',
      categoryKeys: ['sweets'],
      joinedAt: new Date('2026-10-01T00:00:00.000Z'),
      branches: [
        aBranch({ latitude: PUNE.latitude + 0.02, longitude: PUNE.longitude, weeklyHours: {} }),
      ],
    }),
  );
  await kit.seedBusiness(
    aProfile({
      organizationId: ORG_D,
      slug: 'hidden-shop',
      displayName: 'Hidden Chai',
      status: 'onboarding',
    }),
  );
  return kit;
}

async function indexProduct(
  kit: Awaited<ReturnType<typeof setup>>,
  org: OrganizationId,
  name: string,
  slug: string,
) {
  const product = toPublicProduct(
    aSnapshot({ organizationId: org, productId: asId<'ProductId'>(kit.ids.next()), name, slug }),
    { average: 0, count: 0 },
    kit.clock.now(),
  );
  if (product === null) throw new Error('fixture');
  await kit.deps.products.upsert(product);
  await kit.deps.search.index(
    productDocument(product, kit.store.directory.get(org) ?? null, kit.clock.now()),
  );
}

describe('ListDirectory', () => {
  it('lists listed businesses only, featured order by default, with open-now and paths', async () => {
    const kit = await setup();
    const page = await kit.module.queries.listDirectory.execute({}, kit.anonymous());
    expect(page.ok && page.value.items.map((b) => b.slug).sort()).toEqual([
      'chai-point',
      'mumbai-meds',
      'sweet-tooth',
    ]);
    const chai = page.ok ? page.value.items.find((b) => b.slug === 'chai-point') : undefined;
    expect(chai).toMatchObject({ isOpenNow: true, path: '/b/chai-point', distanceKm: null });
  });

  it('filters by category (with sub-categories), verified, open now, city and radius', async () => {
    const kit = await setup();
    const q = kit.module.queries.listDirectory;
    const foodPage = await q.execute({ category: 'food_beverage' }, kit.anonymous());
    expect(foodPage.ok && foodPage.value.items.map((b) => b.slug).sort()).toEqual([
      'chai-point',
      'sweet-tooth',
    ]);
    const verified = await q.execute({ verified: true }, kit.anonymous());
    expect(verified.ok && verified.value.items.map((b) => b.slug)).toEqual(['mumbai-meds']);
    const open = await q.execute({ openNow: true, city: 'Pune' }, kit.anonymous());
    expect(open.ok && open.value.items.map((b) => b.slug)).toEqual(['chai-point']);
    const near = await q.execute(
      { latitude: PUNE.latitude, longitude: PUNE.longitude, radiusKm: 5 },
      kit.anonymous(),
    );
    expect(near.ok && near.value.items.map((b) => b.slug)).toEqual(['chai-point', 'sweet-tooth']);
    expect(near.ok && near.value.items[1]?.distanceKm).toBeCloseTo(2.224, 2);
  });

  it('sorts by name, newest and distance and pages with keyset cursors', async () => {
    const kit = await setup();
    const q = kit.module.queries.listDirectory;
    const byName = await q.execute({ sort: 'name', limit: 2 }, kit.anonymous());
    expect(byName.ok && byName.value.items.map((b) => b.displayName)).toEqual([
      'Chai Point',
      'Mumbai Meds',
    ]);
    const rest = await q.execute(
      {
        sort: 'name',
        limit: 2,
        cursor: byName.ok ? (byName.value.nextCursor ?? undefined) : undefined,
      },
      kit.anonymous(),
    );
    expect(rest.ok && rest.value.items.map((b) => b.displayName)).toEqual(['Sweet Tooth']);
    expect(rest.ok && rest.value.nextCursor).toBeNull();
    const newest = await q.execute({ sort: 'newest' }, kit.anonymous());
    expect(newest.ok && newest.value.items[0]?.slug).toBe('sweet-tooth');
    const distance = await q.execute(
      { latitude: MUMBAI.latitude, longitude: MUMBAI.longitude },
      kit.anonymous(),
    );
    expect(distance.ok && distance.value.items[0]?.slug).toBe('mumbai-meds');
    const noPoint = await q.execute({ sort: 'distance' }, kit.anonymous());
    expect(!noPoint.ok && noPoint.error.code).toBe('MARKETPLACE_LOCATION_REQUIRED');
    const halfPoint = await q.execute({ latitude: 1 }, kit.anonymous());
    expect(!halfPoint.ok && halfPoint.error.code).toBe('VALIDATION_FAILED');
  });

  it('returns map points for located listed businesses', async () => {
    const kit = await setup();
    const points = await kit.module.queries.getDirectoryMap.execute(
      { category: 'pharmacy' },
      kit.anonymous(),
    );
    expect(points.ok && points.value).toEqual([
      expect.objectContaining({
        slug: 'mumbai-meds',
        location: { latitude: MUMBAI.latitude, longitude: MUMBAI.longitude },
      }),
    ]);
  });
});

describe('SearchAll and Suggest', () => {
  it('finds businesses and products with typo tolerance ("chai poin", "chia point")', async () => {
    const kit = await setup();
    await indexProduct(kit, ORG_C, 'Kaju Katli', 'kaju-katli');
    for (const query of ['chai poin', 'chia point', 'Chai Point']) {
      const result = await kit.module.queries.searchAll.execute({ query }, kit.anonymous());
      expect(result.ok && result.value.items[0]).toMatchObject({
        kind: 'business',
        title: 'Chai Point',
        path: '/b/chai-point',
      });
    }
    const product = await kit.module.queries.searchAll.execute(
      { query: 'kaju', kind: 'product' },
      kit.anonymous(),
    );
    expect(product.ok && product.value.items).toEqual([
      expect.objectContaining({
        kind: 'product',
        path: '/b/sweet-tooth/p/kaju-katli',
        businessName: 'Sweet Tooth',
      }),
    ]);
    const hidden = await kit.module.queries.searchAll.execute(
      { query: 'hidden chai' },
      kit.anonymous(),
    );
    expect(hidden.ok && hidden.value.items.map((h) => h.title)).not.toContain('Hidden Chai');
    const tooShort = await kit.module.queries.searchAll.execute({ query: 'c' }, kit.anonymous());
    expect(!tooShort.ok && tooShort.error.code).toBe('VALIDATION_FAILED');
  });

  it('applies business filters to search hits and ranks exact before fuzzy', async () => {
    const kit = await setup();
    await indexProduct(kit, ORG_A, 'Chai Masala', 'chai-masala');
    const all = await kit.module.queries.searchAll.execute({ query: 'chai' }, kit.anonymous());
    expect(all.ok && all.value.items.map((h) => h.title)).toEqual(['Chai Point', 'Chai Masala']);
    const verifiedOnly = await kit.module.queries.searchAll.execute(
      { query: 'chai', verified: true },
      kit.anonymous(),
    );
    expect(verifiedOnly.ok && verifiedOnly.value.items).toEqual([]);
  });

  it('suggests titles while typing, starts-with first', async () => {
    const kit = await setup();
    await indexProduct(kit, ORG_C, 'Mysore Pak', 'mysore-pak');
    const suggestions = await kit.module.queries.suggest.execute({ prefix: 'my' }, kit.anonymous());
    expect(suggestions.ok && suggestions.value).toEqual([
      { kind: 'product', title: 'Mysore Pak', path: '/b/sweet-tooth/p/mysore-pak' },
    ]);
    const words = await kit.module.queries.suggest.execute({ prefix: 'meds' }, kit.anonymous());
    expect(words.ok && words.value.map((s) => s.title)).toEqual(['Mumbai Meds']);
  });
});

describe('recent searches', () => {
  it('records per user, moves repeats to the top, keeps ten and clears', async () => {
    const kit = await setup();
    const record = (query: string) =>
      kit.module.useCases.recordRecentSearch.execute({ query }, kit.customer());
    for (let i = 0; i < 12; i += 1) {
      await record(`query ${i}`);
      kit.clock.advance(1000);
    }
    await record('  QUERY   3 ');
    const listed = await kit.module.queries.listRecentSearches.execute({}, kit.customer());
    expect(listed.ok && listed.value).toHaveLength(10);
    expect(listed.ok && listed.value[0]?.query).toBe('QUERY 3');
    expect(
      listed.ok && listed.value.filter((r) => r.query.toLowerCase() === 'query 3'),
    ).toHaveLength(1);
    expect((await kit.module.useCases.clearRecentSearches.execute({}, kit.customer())).ok).toBe(
      true,
    );
    const cleared = await kit.module.queries.listRecentSearches.execute({}, kit.customer());
    expect(cleared.ok && cleared.value).toEqual([]);
    const anonymous = await kit.module.useCases.recordRecentSearch.execute(
      { query: 'x' },
      kit.anonymous(),
    );
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('categories', () => {
  it('counts distinct listed businesses per category and its sub-categories', async () => {
    const kit = await setup();
    const categories = await kit.module.queries.listCategories.execute({}, kit.anonymous());
    const count = (key: string) =>
      categories.ok ? categories.value.find((c) => c.key === key)?.businessCount : -1;
    expect(count('food_beverage')).toBe(2);
    expect(count('cafe')).toBe(1);
    expect(count('retail')).toBe(1);
    expect(count('services')).toBe(0);
    expect(categories.ok && categories.value.map((c) => c.key).slice(0, 2)).toEqual([
      'retail',
      'grocery',
    ]);
  });

  it('builds a category landing page with trail, children, businesses and products', async () => {
    const kit = await setup();
    await indexProduct(kit, ORG_C, 'Kaju Katli', 'kaju-katli');
    const page = await kit.module.queries.getCategoryPage.execute(
      { categoryKey: 'food_beverage' },
      kit.anonymous(),
    );
    expect(page.ok).toBe(true);
    if (!page.ok) return;
    expect(page.value.category).toMatchObject({ key: 'food_beverage', businessCount: 2 });
    expect(page.value.trail.map((c) => c.key)).toEqual(['food_beverage']);
    expect(page.value.children.map((c) => c.key)).toEqual([
      'cafe',
      'restaurant',
      'bakery',
      'sweets',
    ]);
    expect(page.value.businesses.items.map((b) => b.slug).sort()).toEqual([
      'chai-point',
      'sweet-tooth',
    ]);
    expect(page.value.products.map((p) => p.path)).toEqual(['/b/sweet-tooth/p/kaju-katli']);
    const missing = await kit.module.queries.getCategoryPage.execute(
      { categoryKey: 'spaceships' },
      kit.anonymous(),
    );
    expect(!missing.ok && missing.error.code).toBe('MARKETPLACE_CATEGORY_NOT_FOUND');
  });
});
