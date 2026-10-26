/**
 * Vitest contract suites for this module's ports, published as the test-only
 * `@pravah/identity-access/testing` entry point. They import Vitest, so the runtime entry
 * (`src/index.ts`) must never re-export them.
 */
export { authGatewayContract, type AuthGatewayHarness } from './auth-gateway.contract';
export { sessionRegistryContract, type SessionRegistryHarness } from './session-registry.contract';
export {
  userProfileRepositoryContract,
  type UserProfileRepositoryHarness,
} from './user-profile-repository.contract';
