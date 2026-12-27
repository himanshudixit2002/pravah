/**
 * Test-only entry (`@pravah/payments/testing`, ADR-0085): the shared suites import Vitest, so the
 * runtime entry never re-exports them. A new payment provider proves itself with
 * `paymentGatewayContract`; repository adapters with the repository suites.
 */
export { paymentGatewayContract, type GatewayContractSubject } from './payment-gateway.contract';
export {
  gatewayAccountRepositoryContract,
  paymentEventStoreContract,
  paymentRepositoryContract,
  type PaymentsAdapterBundle,
} from './repositories.contract';
