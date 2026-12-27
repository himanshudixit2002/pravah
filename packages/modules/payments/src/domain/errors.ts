import { defineError } from '@pravah/kernel';

/**
 * Stable error codes of the payments context. SQL functions raise `'CODE: detail'` with the same
 * codes and the Supabase adapters map them back (see `infrastructure/supabase/errors.ts`).
 */
export const PaymentErrors = {
  PaymentNotFound: defineError('PAYMENTS_PAYMENT_NOT_FOUND', 'Payment not found'),
  ReferenceNotFound: defineError(
    'PAYMENTS_REFERENCE_NOT_FOUND',
    'The document to pay was not found',
  ),
  ReferenceNotPayable: defineError(
    'PAYMENTS_REFERENCE_NOT_PAYABLE',
    'Nothing is due on this document',
  ),
  ReferenceUnsupported: defineError(
    'PAYMENTS_REFERENCE_UNSUPPORTED',
    'This kind of document cannot be paid online',
  ),
  InvalidAmount: defineError('PAYMENTS_INVALID_AMOUNT', 'The amount must be greater than zero'),
  AmountExceedsOutstanding: defineError(
    'PAYMENTS_AMOUNT_EXCEEDS_OUTSTANDING',
    'The amount is more than what is due',
  ),
  AmountMismatch: defineError(
    'PAYMENTS_AMOUNT_MISMATCH',
    'The amount the provider reported does not match the payment',
  ),
  CurrencyMismatch: defineError('PAYMENTS_CURRENCY_MISMATCH', 'The currencies do not match'),
  IdempotencyKeyReused: defineError(
    'PAYMENTS_IDEMPOTENCY_KEY_REUSED',
    'This request key was already used for a different payment',
  ),
  CollectionsNotActive: defineError(
    'PAYMENTS_COLLECTIONS_NOT_ACTIVE',
    'Set up online collections before accepting payments',
  ),
  CheckoutUnavailable: defineError(
    'PAYMENTS_CHECKOUT_UNAVAILABLE',
    'This payment can no longer be paid',
  ),
  NotRefundable: defineError('PAYMENTS_NOT_REFUNDABLE', 'Only captured payments can be refunded'),
  RefundExceedsAmount: defineError(
    'PAYMENTS_REFUND_EXCEEDS_AMOUNT',
    'The refund is more than what remains refundable',
  ),
  RefundInProgress: defineError(
    'PAYMENTS_REFUND_IN_PROGRESS',
    'A refund with this key is still being processed',
  ),
  RefundNotFound: defineError('PAYMENTS_REFUND_NOT_FOUND', 'Refund not found'),
  WebhookSignatureInvalid: defineError(
    'PAYMENTS_WEBHOOK_SIGNATURE_INVALID',
    'The webhook signature is not valid',
  ),
  WebhookPayloadInvalid: defineError(
    'PAYMENTS_WEBHOOK_PAYLOAD_INVALID',
    'The webhook body could not be read',
  ),
  WebhookEventNotFound: defineError('PAYMENTS_WEBHOOK_EVENT_NOT_FOUND', 'Webhook event not found'),
  EventOutOfOrder: defineError(
    'PAYMENTS_EVENT_OUT_OF_ORDER',
    'The event arrived before the payment it refers to was captured',
  ),
  DoubleCapture: defineError(
    'PAYMENTS_DOUBLE_CAPTURE',
    'A second payment was captured for the same order',
  ),
  GatewayNotConfigured: defineError(
    'PAYMENTS_GATEWAY_NOT_CONFIGURED',
    'This payment provider is not configured',
  ),
  GatewayRejected: defineError(
    'PAYMENTS_GATEWAY_REJECTED',
    'The payment provider refused the request',
  ),
  GatewayUnavailable: defineError(
    'PAYMENTS_GATEWAY_UNAVAILABLE',
    'The payment provider could not be reached',
  ),
  SimulationDisabled: defineError(
    'PAYMENTS_SIMULATION_DISABLED',
    'Payment simulation is available only in development with the mock provider',
  ),
  LinkNotFound: defineError('PAYMENTS_LINK_NOT_FOUND', 'Payment link not found'),
  LinkNotActive: defineError('PAYMENTS_LINK_NOT_ACTIVE', 'This payment link is no longer active'),
  BankDetailsInvalid: defineError(
    'PAYMENTS_BANK_DETAILS_INVALID',
    'Check the bank account number, IFSC and beneficiary name',
  ),
  UpiVpaMissing: defineError(
    'PAYMENTS_UPI_VPA_MISSING',
    'Add a UPI ID in collection settings first',
  ),
  UpiVpaInvalid: defineError('PAYMENTS_UPI_VPA_INVALID', 'This UPI ID is not valid'),
  CredentialsMissing: defineError(
    'PAYMENTS_CREDENTIALS_MISSING',
    'Connect your payment provider keys first',
  ),
  VaultUnavailable: defineError(
    'PAYMENTS_VAULT_UNAVAILABLE',
    'Secure credential storage is not available',
  ),
  AutopayNotFound: defineError('PAYMENTS_AUTOPAY_NOT_FOUND', 'No autopay mandate was found'),
  AutopayAlreadyActive: defineError(
    'PAYMENTS_AUTOPAY_ALREADY_ACTIVE',
    'Autopay is already set up for this subscription',
  ),
  TransferNotApplicable: defineError(
    'PAYMENTS_TRANSFER_NOT_APPLICABLE',
    'Only captured Route collections are transferred to linked accounts',
  ),
} as const;

export type PaymentErrorCode = (typeof PaymentErrors)[keyof typeof PaymentErrors]['code'];

export const PAYMENT_ERROR_CODES: readonly PaymentErrorCode[] = Object.values(PaymentErrors).map(
  (factory) => factory.code,
);
