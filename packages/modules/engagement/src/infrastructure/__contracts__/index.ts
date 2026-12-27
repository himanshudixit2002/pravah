/**
 * Vitest contract suites for this module's ports, published as the test-only
 * `@pravah/engagement/testing` entry point (ADR-0085 pattern). They import Vitest, so the runtime entry
 * (`src/index.ts`) never re-exports them.
 */
export { prizeRepositoryContract, type PrizeRepositoryFixture } from './prize-repository.contract';
export {
  loyaltyAccountRepositoryContract,
  type LoyaltyAccountRepositoryFixture,
} from './loyalty-account-repository.contract';
export {
  drawEntryRepositoryContract,
  type DrawEntryRepositoryFixture,
} from './entry-repository.contract';
