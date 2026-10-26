import { describe, expect, it } from 'vitest';
import { ORG_A, ORG_B, aProfile } from '../domain/testing/fixtures';
import { createMarketplaceTestKit } from '../infrastructure/test-kit';

async function setup() {
  const kit = createMarketplaceTestKit();
  await kit.seedBusiness(aProfile());
  await kit.seedBusiness(
    aProfile({ organizationId: ORG_B, slug: 'other-shop', displayName: 'Other Shop' }),
  );
  return kit;
}

describe('RefreshBusinessListing', () => {
  it('lets the service, platform admins and the business own managers refresh', async () => {
    const kit = await setup();
    kit.fakes.profiles.put(aProfile({ displayName: 'Chai Point Cafe' }));
    const own = await kit.module.useCases.refreshBusinessListing.execute(
      { organizationId: ORG_A },
      kit.member(ORG_A, ['organization.manage']),
    );
    expect(own.ok && own.value.displayName).toBe('Chai Point Cafe');
    for (const ctx of [kit.service(), kit.platformAdmin()]) {
      expect(
        (await kit.module.useCases.refreshBusinessListing.execute({ organizationId: ORG_B }, ctx))
          .ok,
      ).toBe(true);
    }
  });

  it('refuses other organizations, missing permissions, anonymous callers and unknown businesses', async () => {
    const kit = await setup();
    const other = await kit.module.useCases.refreshBusinessListing.execute(
      { organizationId: ORG_B },
      kit.member(ORG_A, '*'),
    );
    expect(!other.ok && other.error.code).toBe('FORBIDDEN');
    const viewer = await kit.module.useCases.refreshBusinessListing.execute(
      { organizationId: ORG_A },
      kit.member(ORG_A, ['product.view']),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    const anonymous = await kit.module.useCases.refreshBusinessListing.execute(
      { organizationId: ORG_A },
      kit.anonymous(),
    );
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    kit.fakes.profiles.remove(ORG_B);
    const gone = await kit.module.useCases.refreshBusinessListing.execute(
      { organizationId: ORG_B },
      kit.service(),
    );
    expect(!gone.ok && gone.error.code).toBe('MARKETPLACE_BUSINESS_NOT_FOUND');
    expect(kit.store.directory.has(ORG_B)).toBe(false);
  });
});

describe('RefreshStaleListings', () => {
  it('refreshes only rows whose profile changed after their last refresh (service role only)', async () => {
    const kit = await setup();
    kit.clock.advance(60_000);
    kit.fakes.profiles.put(aProfile({ displayName: 'Renamed', updatedAt: kit.clock.now() }));
    kit.clock.advance(60_000);
    const forbidden = await kit.module.useCases.refreshStaleListings.execute(
      {},
      kit.member(ORG_A, '*'),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const result = await kit.module.useCases.refreshStaleListings.execute({}, kit.service());
    expect(result).toEqual({ ok: true, value: { refreshed: 1 } });
    expect(kit.store.directory.get(ORG_A)?.displayName).toBe('Renamed');
    const again = await kit.module.useCases.refreshStaleListings.execute(
      { limit: 10 },
      kit.service(),
    );
    expect(again).toEqual({ ok: true, value: { refreshed: 0 } });
  });
});

describe('SetFeaturedBusiness', () => {
  it('is platform curation only', async () => {
    const kit = await setup();
    const owner = await kit.module.useCases.setFeaturedBusiness.execute(
      { organizationId: ORG_A, featured: true },
      kit.member(ORG_A, '*'),
    );
    expect(!owner.ok && owner.error.code).toBe('FORBIDDEN');
    const admin = await kit.module.useCases.setFeaturedBusiness.execute(
      { organizationId: ORG_A, featured: true },
      kit.platformAdmin(),
    );
    expect(admin.ok && admin.value.isFeatured).toBe(true);
    await kit.module.useCases.refreshBusinessListing.execute(
      { organizationId: ORG_A },
      kit.service(),
    );
    expect(kit.store.directory.get(ORG_A)?.isFeatured).toBe(true);
    const unknown = await kit.module.useCases.setFeaturedBusiness.execute(
      { organizationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', featured: true },
      kit.service(),
    );
    expect(!unknown.ok && unknown.error.code).toBe('MARKETPLACE_BUSINESS_NOT_FOUND');
  });
});
