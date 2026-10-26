/**
 * Vitest contract suites for this module's ports, published as the test-only
 * `@pravah/audit/testing` entry point. They import Vitest, so the runtime entry
 * (`src/index.ts`) must never re-export them.
 */
export { auditTrailContract, type AuditStoreUnderTest } from './audit-trail.contract';
export {
  impersonationSessionsContract,
  type ImpersonationStoreUnderTest,
} from './impersonation-sessions.contract';
