/**
 * Vitest contract suites for this module's ports, published as the test-only
 * `@pravah/reviews/testing` entry point. They import Vitest, so the runtime entry (`src/index.ts`)
 * must never re-export them.
 */
export { reviewRepositoryContract } from './review-repository.contract';
export { helpfulVoteRepositoryContract, replyRepositoryContract } from './engagement.contract';
export { readSideContract } from './read-side.contract';
export { postedBy, stored, type BundleFactory, type ReviewsAdapterBundle } from './fixtures';
