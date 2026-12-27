import { err, type AsyncResult, type DomainError, type Result } from '@pravah/kernel';
import { type CheckoutDescriptor } from '../../domain/checkout';
import { PaymentErrors } from '../../domain/errors';
import {
  type GatewayOnboarding,
  type GatewayOrderResult,
  type GatewayPayment,
  type GatewayPaymentLink,
  type GatewayRefund,
  type GatewaySettlement,
  type GatewaySubscriptionInfo,
  type GatewayTransfer,
  type LinkedAccount,
  type ParsedWebhook,
  type PaymentGateway,
  type WebhookParser,
} from '../../domain/gateway';

function notConfigured(operation: string): DomainError {
  return PaymentErrors.GatewayNotConfigured({ provider: 'stripe', operation });
}

function refuse<T>(operation: string): AsyncResult<T> {
  return Promise.resolve(err(notConfigured(operation)));
}

/**
 * Stripe-ready by construction (SPEC: adapters, never switch statements): the port shape exists and
 * passes the shared contract suite in "not configured" mode (`supportsLive: false`); every operation
 * answers `PAYMENTS_GATEWAY_NOT_CONFIGURED` until the real adapter is written.
 * TODO(later-stripe): implement PaymentIntents, Checkout Sessions, refunds and Connect transfers.
 */
export class StripeGateway implements PaymentGateway {
  readonly provider = 'stripe' as const;
  readonly supportsLive = false;

  describeCheckout(): Result<CheckoutDescriptor, DomainError> {
    return err(notConfigured('describeCheckout'));
  }

  createOrder(): AsyncResult<GatewayOrderResult> {
    return refuse('createOrder');
  }

  capturePayment(): AsyncResult<GatewayPayment> {
    return refuse('capturePayment');
  }

  fetchPayment(): AsyncResult<GatewayPayment> {
    return refuse('fetchPayment');
  }

  listPayments(): AsyncResult<readonly GatewayPayment[]> {
    return refuse('listPayments');
  }

  createPaymentLink(): AsyncResult<GatewayPaymentLink> {
    return refuse('createPaymentLink');
  }

  cancelPaymentLink(): AsyncResult<GatewayPaymentLink> {
    return refuse('cancelPaymentLink');
  }

  createRefund(): AsyncResult<GatewayRefund> {
    return refuse('createRefund');
  }

  createSubscription(): AsyncResult<GatewaySubscriptionInfo> {
    return refuse('createSubscription');
  }

  cancelSubscription(): AsyncResult<GatewaySubscriptionInfo> {
    return refuse('cancelSubscription');
  }

  createTransfer(): AsyncResult<GatewayTransfer> {
    return refuse('createTransfer');
  }

  listSettlements(): AsyncResult<readonly GatewaySettlement[]> {
    return refuse('listSettlements');
  }
}

/** Stripe webhooks are not parsed yet. TODO(later-stripe): verify `Stripe-Signature` and map events. */
export class StripeWebhookParser implements WebhookParser {
  readonly provider = 'stripe' as const;

  parse(): Result<ParsedWebhook, DomainError> {
    return err(notConfigured('parseWebhook'));
  }

  normalize(): Result<ParsedWebhook, DomainError> {
    return err(notConfigured('parseWebhook'));
  }
}

/** Stripe Connect onboarding is not built yet. TODO(later-stripe): Connect account links. */
export class StripeOnboarding implements GatewayOnboarding {
  createLinkedAccount(): AsyncResult<LinkedAccount> {
    return refuse('createLinkedAccount');
  }

  status(): AsyncResult<LinkedAccount> {
    return refuse('linkedAccountStatus');
  }
}
