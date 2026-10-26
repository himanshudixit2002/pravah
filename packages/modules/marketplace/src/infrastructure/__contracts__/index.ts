/**
 * Vitest contract suites for this module's ports, published as the test-only
 * `@pravah/marketplace/testing` entry point (ADR-0085). They import Vitest, so the runtime entry
 * (`src/index.ts`) must never re-export them.
 */
export {
  announcementRepositoryContract,
  type AnnouncementRepositoryFixture,
} from './announcement-repository.contract';
export {
  followRepositoryContract,
  type FollowRepositoryFixture,
} from './follow-repository.contract';
export {
  recentSearchRepositoryContract,
  type RecentSearchRepositoryFixture,
} from './recent-search-repository.contract';
export { searchIndexContract, type SearchIndexFixture } from './search-index.contract';
export {
  storefrontRepositoryContract,
  type StorefrontRepositoryFixture,
} from './storefront-repository.contract';
