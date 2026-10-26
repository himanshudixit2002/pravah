/**
 * Vitest contract suites for this module's ports, published as the test-only
 * `@pravah/purchasing/testing` entry point (ADR-0085). They import Vitest, so the runtime entry
 * (`src/index.ts`) never re-exports them.
 */
export {
  expenseCategoryRepositoryContract,
  type ExpenseCategoryRepositoryFixture,
} from './expense-category-repository.contract';
export {
  vendorRepositoryContract,
  type VendorRepositoryFixture,
} from './vendor-repository.contract';
