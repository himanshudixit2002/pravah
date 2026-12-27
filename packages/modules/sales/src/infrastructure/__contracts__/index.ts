/**
 * Contract suites of the sales ports, for test code only (`@pravah/sales/testing`). They import
 * Vitest, so the runtime entry never re-exports them (ADR-0085).
 */
export { documentShareSenderContract } from './document-share-sender.contract';
export { invoiceRepositoryContract, type InvoiceStoreFixture } from './invoice-repository.contract';
export { qrSignerContract } from './qr-signer.contract';
export {
  CONTRACT_CART,
  rewardsRedemptionContract,
  type RewardsRedemptionFixture,
} from './rewards-redemption.contract';
