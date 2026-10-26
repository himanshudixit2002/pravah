import { IMAGE_FILE, TEST_ORGANIZATION_A, createCatalogTestKit } from '@pravah/catalog';
import { createInMemoryCustomers } from '@pravah/customers';
import {
  asId,
  createActorContext,
  FixedClock,
  MemoryLogger,
  Money,
  ok,
  SequentialIdGenerator,
} from '@pravah/kernel';
import { createOrganizationsTestKit } from '@pravah/organizations';
import { describe, expect, it } from 'vitest';
import { CatalogPublishedProductSource } from './catalog-product-source';
import { CustomersAudienceSource, CustomersNameLookup } from './customers-sources';
import { FilesPublicUrls } from './files-public-urls';
import { OrganizationsProfileSource } from './organizations-profile-source';

describe('CatalogPublishedProductSource', () => {
  it('reads a published product with its price, images, platform category and collections', async () => {
    const kit = createCatalogTestKit();
    const category = await kit.seedCategory('Tea');
    const updated = await kit.updateCategory.execute(
      { categoryId: category.id, expectedVersion: category.version, platformCategoryKey: 'cafe' },
      kit.ownerA,
    );
    expect(updated.ok).toBe(true);
    const product = await kit.seedProduct({ categoryId: category.id, status: 'active' });
    const published = await kit.publishToMarketplace.execute({ productId: product.id }, kit.ownerA);
    expect(published.ok).toBe(true);
    const collection = await kit.createCollection.execute(
      { name: 'New arrivals', productIds: [product.id] },
      kit.ownerA,
    );
    expect(collection.ok).toBe(true);
    const source = new CatalogPublishedProductSource(
      kit.deps.products,
      kit.deps.categories,
      kit.deps.collections,
      () => kit.harness.clock.now(),
    );
    const snapshot = await source.get(TEST_ORGANIZATION_A, asId<'ProductId'>(product.id));
    expect(snapshot.ok && snapshot.value).toMatchObject({
      isPublished: true,
      name: 'Masala Chai',
      categoryKey: 'cafe',
      imageFileIds: [IMAGE_FILE],
      collectionIds: [collection.ok ? collection.value.id : ''],
    });
    expect(snapshot.ok && snapshot.value?.variants[0]?.price.equals(Money.of(10000, 'INR'))).toBe(
      true,
    );
    expect(
      await source.get(
        TEST_ORGANIZATION_A,
        asId<'ProductId'>('30000000-0000-4000-8000-0000000000ff'),
      ),
    ).toEqual(ok(null));
  });

  it('reports a draft product as not published', async () => {
    const kit = createCatalogTestKit();
    const product = await kit.seedProduct({ status: 'draft' });
    const source = new CatalogPublishedProductSource(
      kit.deps.products,
      kit.deps.categories,
      kit.deps.collections,
      () => kit.harness.clock.now(),
    );
    const snapshot = await source.get(TEST_ORGANIZATION_A, asId<'ProductId'>(product.id));
    expect(snapshot.ok && snapshot.value?.isPublished).toBe(false);
  });
});

describe('OrganizationsProfileSource', () => {
  it('maps an organization and its branches to a listing profile', async () => {
    const kit = createOrganizationsTestKit();
    const seeded = await kit.seedOrganization('chai-point');
    const source = new OrganizationsProfileSource(kit.deps.organizations, kit.deps.branches);
    const profile = await source.get(seeded.organizationId);
    expect(profile.ok && profile.value).toMatchObject({
      slug: 'chai-point',
      displayName: 'Chai Point',
      status: 'onboarding',
      verified: false,
      categoryKeys: ['food'],
    });
    expect(profile.ok && profile.value?.branches.map((b) => [b.isDefault, b.isActive])).toEqual([
      [true, true],
    ]);
    expect(
      await source.get(asId<'OrganizationId'>('cccccccc-cccc-4ccc-8ccc-cccccccccccc')),
    ).toEqual(ok(null));
  });
});

describe('customers adapters', () => {
  const clock = new FixedClock('2026-10-26T04:30:00.000Z');
  const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  const ctx = createActorContext({
    organizationId: ORG,
    actorId: asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001'),
    permissions: '*',
    clock,
    logger: new MemoryLogger(),
  });

  it('reads a display name and the consent facts of a segment', async () => {
    const customers = createInMemoryCustomers({ clock, ids: new SequentialIdGenerator() });
    const ravi = await customers.useCases.createCustomer.execute(
      {
        displayName: 'Ravi Kumar',
        phone: '9876543210',
        tags: ['vip'],
        consent: { marketing: true },
      },
      ctx,
    );
    const meera = await customers.useCases.createCustomer.execute(
      { displayName: 'Meera', tags: ['vip'] },
      ctx,
    );
    if (!ravi.ok || !meera.ok) throw new Error('customers fixture');
    const segment = await customers.useCases.createSegment.execute(
      { name: 'VIP', conditions: { all: [{ fact: 'tags', op: 'contains', value: 'vip' }] } },
      ctx,
    );
    if (!segment.ok) throw new Error(segment.error.toString());
    const names = new CustomersNameLookup(customers.fakes.customers);
    expect(await names.displayName(ORG, asId<'CustomerId'>(ravi.value.customer.id))).toEqual(
      ok('Ravi Kumar'),
    );
    const audience = new CustomersAudienceSource(
      customers.fakes.segments,
      customers.fakes.customers,
    );
    const candidates = await audience.candidates(ORG, asId<'SegmentId'>(segment.value.id));
    expect(
      candidates.ok &&
        candidates.value?.map((c) => [c.customerId, c.marketingConsent, c.userId]).sort(),
    ).toEqual(
      [
        [ravi.value.customer.id, true, null],
        [meera.value.customer.id, false, null],
      ].sort(),
    );
    expect(
      await audience.candidates(ORG, asId<'SegmentId'>('70000000-0000-4000-8000-0000000000ff')),
    ).toEqual(ok(null));
  });
});

describe('FilesPublicUrls', () => {
  it('resolves public files only, once per id', async () => {
    const lookups: string[] = [];
    const urls = new FilesPublicUrls(
      {
        findPublicRef: (id) => {
          lookups.push(id);
          return Promise.resolve(
            ok(
              id === 'public-1'
                ? {
                    id,
                    ref: { bucket: 'public-media', path: `org/${id}.png` },
                    contentType: 'image/png',
                    width: null,
                    height: null,
                  }
                : null,
            ),
          );
        },
      },
      { getPublicUrl: (ref) => `https://cdn.example/${ref.bucket}/${ref.path}` },
    );
    const resolved = await urls.resolve(['public-1', 'private-1', 'public-1']);
    expect(resolved.ok && [...resolved.value.entries()]).toEqual([
      ['public-1', 'https://cdn.example/public-media/org/public-1.png'],
    ]);
    expect(lookups).toEqual(['public-1', 'private-1']);
  });
});
