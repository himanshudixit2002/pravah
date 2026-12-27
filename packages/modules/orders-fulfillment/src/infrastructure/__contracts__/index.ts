/**
 * Vitest contract suites for this module's ports, published as the test-only
 * `@pravah/orders-fulfillment/testing` entry point (ADR-0085). They import Vitest, so the runtime
 * entry (`src/index.ts`) never re-exports them.
 */
export { type OrdersContractFixture } from './fixture';
export { orderRepositoryContract } from './order-repository.contract';
export {
  orderSettingsRepositoryContract,
  returnRepositoryContract,
} from './returns-settings.contract';
