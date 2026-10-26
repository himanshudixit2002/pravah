/**
 * `@pravah/tax/testing`: the shared contract suites, for test code only (they import Vitest and
 * fast-check). Any tax regime must pass `taxCalculatorContract`; any adapter of a repository port must
 * pass its suite. Run them with `describeContract` from `@pravah/testing`.
 */
export { gstLedgerRepositoryContract } from './gst-ledger-repository.contract';
export { hsnRepositoryContract } from './hsn-repository.contract';
export { rateScheduleRepositoryContract } from './rate-schedule-repository.contract';
export { taxCalculatorContract } from './tax-calculator.contract';
