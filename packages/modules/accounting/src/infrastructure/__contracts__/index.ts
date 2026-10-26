/**
 * Vitest contract suites for this module's ports, published as the test-only
 * `@pravah/accounting/testing` entry point (ADR-0085 pattern). They import Vitest, so the runtime
 * entry (`src/index.ts`) must never re-export them.
 */
export {
  accountRepositoryContract,
  type AccountRepositoryFixture,
} from './account-repository.contract';
export {
  bankAccountRepositoryContract,
  type BankAccountRepositoryFixture,
} from './bank-account-repository.contract';
export {
  fixedAssetRepositoryContract,
  type FixedAssetRepositoryFixture,
  type PreparedPosting,
} from './fixed-asset-repository.contract';
export {
  journalRepositoryContract,
  type JournalRepositoryFixture,
} from './journal-repository.contract';
export {
  periodRepositoryContract,
  type PeriodRepositoryFixture,
} from './period-repository.contract';
export { reportReadModelContract, type ReportReadModelFixture } from './report-read-model.contract';
export {
  statementRepositoryContract,
  type StatementRepositoryFixture,
} from './statement-repository.contract';
