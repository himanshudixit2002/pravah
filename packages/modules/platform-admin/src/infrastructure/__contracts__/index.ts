/**
 * Vitest contract suites for this module's ports, published as the test-only
 * `@pravah/platform-admin/testing` entry point (ADR-0085). They import Vitest, so the runtime
 * entry (`src/index.ts`) never re-exports them. Rewards, engagement and reviews run the suites
 * for the ports they depend on against their own fakes.
 */
export { blocklistLookupContract, type BlocklistLookupFixture } from './blocklist-lookup.contract';
export { riskSignalSinkContract, type RiskSignalSinkFixture } from './risk-signal-sink.contract';
export { reportContentContract, type ReportContentFixture } from './report-content.contract';
export {
  impersonationTokensContract,
  type ImpersonationTokensFixture,
} from './impersonation-tokens.contract';
export {
  jobRunRepositoryContract,
  type JobRunRepositoryFixture,
} from './job-run-repository.contract';
