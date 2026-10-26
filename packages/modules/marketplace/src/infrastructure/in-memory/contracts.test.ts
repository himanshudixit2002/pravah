import { describeContract } from '@pravah/testing';
import { FIXTURE_NOW, ORG_A, ORG_B, aProfile } from '../../domain/testing/fixtures';
import { createMarketplaceTestKit } from '../test-kit';
import {
  announcementRepositoryContract,
  followRepositoryContract,
  recentSearchRepositoryContract,
  searchIndexContract,
  storefrontRepositoryContract,
} from '../__contracts__';

const ORG_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' as typeof ORG_A;
const SEGMENT = '70000000-0000-4000-8000-000000000001' as Parameters<
  ReturnType<typeof createMarketplaceTestKit>['fakes']['audience']['set']
>[1];

async function kitWithBusinesses() {
  const kit = createMarketplaceTestKit({ now: FIXTURE_NOW.toISOString() });
  const listed = await kit.seedBusiness(aProfile());
  const verified = await kit.seedBusiness(
    aProfile({
      organizationId: ORG_B,
      slug: 'verified-shop',
      displayName: 'Verified Shop',
      verified: true,
    }),
  );
  const unlisted = await kit.seedBusiness(
    aProfile({
      organizationId: ORG_C,
      slug: 'hidden-shop',
      displayName: 'Hidden Shop',
      status: 'onboarding',
    }),
  );
  return { kit, listed, verified, unlisted };
}

describeContract(
  'SearchIndex',
  async () => {
    const { kit, listed, verified, unlisted } = await kitWithBusinesses();
    // the seeded business documents would match "chai"; the suite indexes its own documents
    kit.store.documents.clear();
    return {
      index: kit.deps.search,
      seedBusinesses: (entries) => {
        for (const entry of entries) kit.store.directory.set(entry.organizationId, entry);
        return Promise.resolve();
      },
      listed,
      verified,
      unlisted,
      now: FIXTURE_NOW,
    };
  },
  searchIndexContract,
  'InMemorySearchIndex',
);

describeContract(
  'FollowRepository',
  async () => {
    const { kit } = await kitWithBusinesses();
    return {
      follows: kit.deps.follows,
      listedA: ORG_A,
      listedB: ORG_B,
      unlisted: ORG_C,
      now: FIXTURE_NOW,
    };
  },
  followRepositoryContract,
  'InMemoryFollowRepository',
);

describeContract(
  'StorefrontRepository',
  async () => {
    const { kit, listed } = await kitWithBusinesses();
    return {
      storefronts: kit.deps.storefronts,
      organizationId: listed.organizationId,
      slug: listed.slug,
      now: FIXTURE_NOW,
    };
  },
  storefrontRepositoryContract,
  'InMemoryStorefrontRepository',
);

describeContract(
  'RecentSearchRepository',
  () => {
    const kit = createMarketplaceTestKit();
    return { searches: kit.deps.recentSearches, now: FIXTURE_NOW };
  },
  recentSearchRepositoryContract,
  'InMemoryRecentSearchRepository',
);

describeContract(
  'AnnouncementRepository',
  async () => {
    const { kit } = await kitWithBusinesses();
    return {
      announcements: kit.deps.announcements,
      organizationId: ORG_A,
      segmentId: SEGMENT,
      seedSegment: (candidates) => {
        kit.fakes.audience.set(ORG_A, SEGMENT, candidates);
        return Promise.resolve();
      },
      now: FIXTURE_NOW,
    };
  },
  announcementRepositoryContract,
  'InMemoryAnnouncementRepository',
);
