import { type AsyncResult, type DomainError, type Money, type Result } from '@pravah/kernel';
import { type CheckoutDescriptor, type CheckoutDisplay } from './checkout';
import { type GatewayProvider, type PaymentMethod } from './constants';
import { type GatewayEvent } from './gateway-event';
import { type GatewayNotes } from './notes';

export interface DateWindow {
  readonly from: Date;
  readonly to: Date;
}

export interface GatewayOrderRequest {
  readonly amount: Money;
  /** Our payment id: shows up as the receipt on the provider dashboard. */
  readonly receipt: string;
  readonly notes: GatewayNotes;
  readonly display: CheckoutDisplay;
}

export interface GatewayOrderResult {
  readonly gatewayOrderId: string;
  readonly amount: Money;
  readonly checkout: CheckoutDescriptor;
}

export const GATEWAY_PAYMENT_STATUSES = [
  'created',
  'authorized',
  'captured',
  'refunded',
  'failed',
] as const;
export type GatewayPaymentStatus = (typeof GATEWAY_PAYMENT_STATUSES)[number];

export interface GatewayPayment {
  readonly gatewayPaymentId: string;
  readonly gatewayOrderId: string | null;
  readonly amount: Money;
  readonly status: GatewayPaymentStatus;
  readonly method: PaymentMethod;
  readonly fee: Money | null;
  readonly tax: Money | null;
  readonly refunded: Money;
  readonly notes: GatewayNotes;
  readonly failureReason: string | null;
  readonly createdAt: Date;
  readonly capturedAt: Date | null;
}

export interface GatewayPaymentLinkRequest {
  readonly amount: Money;
  readonly description: string;
  readonly customer: {
    readonly name: string | null;
    readonly email: string | null;
    readonly contact: string | null;
  };
  readonly notes: GatewayNotes;
  readonly expiresAt: Date | null;
  /** Our link id; unique per gateway account. */
  readonly referenceId: string;
}

export interface GatewayPaymentLink {
  readonly gatewayLinkId: string;
  readonly shortUrl: string;
  readonly amount: Money;
  readonly status: 'created' | 'paid' | 'cancelled' | 'expired';
  readonly expiresAt: Date | null;
}

export interface GatewayRefundRequest {
  readonly gatewayPaymentId: string;
  readonly amount: Money;
  /** Our refund id (the receipt and a note), so a webhook finds the refund we reserved. */
  readonly receipt: string;
  readonly notes: GatewayNotes;
  /** Route payments: reverse the transfer to the linked account by the same amount. */
  readonly reverseTransfers: boolean;
}

export interface GatewayRefund {
  readonly gatewayRefundId: string;
  readonly gatewayPaymentId: string;
  readonly amount: Money;
  readonly status: 'pending' | 'processed' | 'failed';
  readonly processedAt: Date | null;
}

export interface GatewaySubscriptionRequest {
  readonly gatewayPlanId: string;
  readonly totalCount: number;
  readonly notes: GatewayNotes;
  readonly startAt: Date | null;
}

export interface GatewaySubscriptionInfo {
  readonly gatewaySubscriptionId: string;
  readonly gatewayPlanId: string;
  readonly status: GatewaySubscriptionStatusFromGateway;
  readonly shortUrl: string | null;
  readonly currentStart: Date | null;
  readonly currentEnd: Date | null;
}

export type GatewaySubscriptionStatusFromGateway =
  | 'created'
  | 'authenticated'
  | 'active'
  | 'pending'
  | 'halted'
  | 'paused'
  | 'cancelled'
  | 'completed';

export interface GatewayTransferRequest {
  readonly gatewayPaymentId: string;
  readonly linkedAccountId: string;
  readonly amount: Money;
  readonly notes: GatewayNotes;
}

export interface GatewayTransfer {
  readonly gatewayTransferId: string;
  readonly gatewayPaymentId: string;
  readonly linkedAccountId: string;
  readonly amount: Money;
  readonly status: 'pending' | 'processed' | 'failed' | 'reversed';
  readonly processedAt: Date | null;
}

export interface GatewaySettlement {
  readonly providerSettlementId: string;
  readonly amount: Money;
  readonly fees: Money;
  readonly tax: Money;
  readonly status: string;
  readonly utr: string | null;
  readonly settledAt: Date;
  readonly gatewayPaymentIds: readonly string[];
}

/**
 * The one gateway abstraction both money flows use. Secrets stay inside the adapter; results carry
 * only public data. Adapters: `MockPaymentGateway` (default), `RazorpayGateway`, `StripeGateway`
 * (not configured: every call returns `PAYMENTS_GATEWAY_NOT_CONFIGURED`, `supportsLive` false).
 */
export interface PaymentGateway {
  readonly provider: GatewayProvider;
  /** False when the adapter only implements the port shape (the contract suite checks both modes). */
  readonly supportsLive: boolean;
  /** The checkout descriptor for an existing order (re-opening checkout); public key id only. */
  describeCheckout(request: {
    readonly orderId: string;
    readonly amount: Money;
    readonly notes: GatewayNotes;
    readonly display: CheckoutDisplay;
  }): Result<CheckoutDescriptor, DomainError>;
  createOrder(request: GatewayOrderRequest): AsyncResult<GatewayOrderResult>;
  /** Manual capture of an authorized payment (orders use automatic capture by default). */
  capturePayment(gatewayPaymentId: string, amount: Money): AsyncResult<GatewayPayment>;
  fetchPayment(gatewayPaymentId: string): AsyncResult<GatewayPayment>;
  /** Every payment created in the window (reconciliation). */
  listPayments(window: DateWindow): AsyncResult<readonly GatewayPayment[]>;
  createPaymentLink(request: GatewayPaymentLinkRequest): AsyncResult<GatewayPaymentLink>;
  cancelPaymentLink(gatewayLinkId: string): AsyncResult<GatewayPaymentLink>;
  createRefund(request: GatewayRefundRequest): AsyncResult<GatewayRefund>;
  createSubscription(request: GatewaySubscriptionRequest): AsyncResult<GatewaySubscriptionInfo>;
  cancelSubscription(
    gatewaySubscriptionId: string,
    atCycleEnd: boolean,
  ): AsyncResult<GatewaySubscriptionInfo>;
  createTransfer(request: GatewayTransferRequest): AsyncResult<GatewayTransfer>;
  listSettlements(window: DateWindow): AsyncResult<readonly GatewaySettlement[]>;
}

/** HMAC-SHA256 (hex) webhook signatures, through Web Crypto in every runtime. */
export interface WebhookVerifier {
  verify(rawBody: string, signature: string, secret: string): Promise<boolean>;
  sign(rawBody: string, secret: string): Promise<string>;
}

export interface WebhookHints {
  /** The provider's event id header (`x-razorpay-event-id`), when it sends one. */
  readonly eventId: string | null;
}

export interface ParsedWebhook {
  readonly providerEventId: string;
  readonly eventType: string;
  readonly payload: unknown;
  readonly event: GatewayEvent;
}

/** Provider payload -> normalized `GatewayEvent`. Pure: no I/O, no secrets. */
export interface WebhookParser {
  readonly provider: GatewayProvider;
  parse(rawBody: string, hints: WebhookHints): Result<ParsedWebhook, DomainError>;
  /** Re-reads a stored payload (retrying a parked event; its signature was verified on arrival). */
  normalize(payload: unknown, hints: WebhookHints): Result<ParsedWebhook, DomainError>;
}

export interface LinkedAccountRequest {
  readonly organizationId: string;
  readonly legalName: string;
  readonly email: string;
  readonly phone: string;
  readonly businessType: string;
  readonly bankAccount: {
    readonly accountNumber: string;
    readonly ifsc: string;
    readonly beneficiaryName: string;
  };
}

export interface LinkedAccount {
  readonly linkedAccountId: string;
  readonly status: 'pending' | 'active' | 'rejected';
  readonly rejectionReason: string | null;
}

/** Route linked-account onboarding. The mock approves at once; real KYC is `TODO(later-kyc)`. */
export interface GatewayOnboarding {
  createLinkedAccount(request: LinkedAccountRequest): AsyncResult<LinkedAccount>;
  status(linkedAccountId: string): AsyncResult<LinkedAccount>;
}

export interface SimulatedWebhook {
  readonly rawBody: string;
  readonly signature: string;
  readonly eventId: string;
}

/** Development only: produces a signed webhook as if the payer completed (or failed) checkout. */
export interface PaymentSimulator {
  /**
   * Builds the webhook from the stored payment (amount, order and notes), so it works even when the
   * order was created by another process's mock.
   */
  simulate(input: {
    readonly gatewayOrderId: string;
    readonly amount: Money;
    readonly notes: GatewayNotes;
    readonly outcome: 'captured' | 'failed';
    readonly method: PaymentMethod;
  }): AsyncResult<SimulatedWebhook>;
}
