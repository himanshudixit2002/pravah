/**
 * Contract suites for the ports other packages implement (the files store, notifications
 * delivery, accounting's cash position, extra renderers) and for the repositories. They import
 * Vitest, so they are published only through the test-only `@pravah/reporting/testing` entry,
 * never from `src/index.ts` (ADR-0085 pattern, ADR-0127).
 */
export {
  cashPositionSourceContract,
  reportDeliveryContract,
  reportFileStoreContract,
  reportRendererContract,
} from './gateways.contract';
export {
  reportExportRepositoryContract,
  reportScheduleRepositoryContract,
  savedFilterRepositoryContract,
  widgetLayoutRepositoryContract,
} from './repositories.contract';
