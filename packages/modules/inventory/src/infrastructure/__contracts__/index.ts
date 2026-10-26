/**
 * Vitest contract suites for this module's ports, published as the test-only
 * `@pravah/inventory/testing` entry point (ADR-0085 pattern). They import Vitest, so the runtime
 * entry (`src/index.ts`) must never re-export them.
 */
export {
  settingsRepositoryContract,
  type SettingsRepositoryFixture,
} from './settings-repository.contract';
export { stockRepositoryContract, type StockRepositoryFixture } from './stock-repository.contract';
export {
  transferRepositoryContract,
  type TransferRepositoryFixture,
} from './transfer-repository.contract';
