import { err, ok, type AsyncResult, type Clock, type OrganizationId } from '@pravah/kernel';
import { type GatewayProvider } from '../../domain/constants';
import { PaymentErrors } from '../../domain/errors';
import { type GatewayAccount } from '../../domain/gateway-account';
import {
  type GatewayOnboarding,
  type PaymentGateway,
  type WebhookParser,
} from '../../domain/gateway';
import {
  type GatewayCredentials,
  type GatewayKeys,
  type GatewayResolver,
} from '../../domain/ports';
import { RazorpayGateway } from '../razorpay/gateway';
import { type FetchLike } from '../razorpay/http';
import { RazorpayOnboarding } from '../razorpay/onboarding';
import { RazorpayWebhookParser } from '../razorpay/webhook-parser';
import { MockPaymentGateway } from './mock-gateway';
import { MockGatewayOnboarding } from './mock-onboarding';
import { MockGatewayState } from './mock-state';
import { StripeGateway, StripeOnboarding, StripeWebhookParser } from './stripe-gateway';

/**
 * Chooses gateways by provider. Route collections and platform billing use the platform account;
 * a connected organization gets a gateway built from its own keys (cached per organization).
 */
export class DefaultGatewayResolver implements GatewayResolver {
  private readonly connected = new Map<string, PaymentGateway>();

  constructor(
    readonly provider: GatewayProvider,
    private readonly platformGateway: PaymentGateway,
    private readonly credentials: GatewayCredentials,
    private readonly webhookParser: WebhookParser,
    private readonly build: (keys: GatewayKeys) => PaymentGateway,
  ) {}

  platform(): PaymentGateway {
    return this.platformGateway;
  }

  async forAccount(account: GatewayAccount | null): AsyncResult<PaymentGateway> {
    if (account?.mode !== 'connected') return ok(this.platformGateway);
    const cached = this.connected.get(account.organizationId);
    if (cached) return ok(cached);
    const keys = await this.credentials.forOrganization(account.organizationId);
    if (!keys.ok) return keys;
    if (keys.value === null)
      return err(PaymentErrors.CredentialsMissing({ organizationId: account.organizationId }));
    const gateway = this.build(keys.value);
    this.connected.set(account.organizationId, gateway);
    return ok(gateway);
  }

  async webhookSecret(organizationId: OrganizationId | null): AsyncResult<string> {
    if (organizationId === null) {
      const platform = this.credentials.platform();
      return platform === null
        ? err(PaymentErrors.GatewayNotConfigured({ provider: this.provider }))
        : ok(platform.webhookSecret);
    }
    const keys = await this.credentials.forOrganization(organizationId);
    if (!keys.ok) return keys;
    return keys.value === null
      ? err(PaymentErrors.CredentialsMissing({ organizationId }))
      : ok(keys.value.webhookSecret);
  }

  parser(): WebhookParser {
    return this.webhookParser;
  }
}

export interface GatewaySetup {
  readonly resolver: GatewayResolver;
  readonly onboarding: GatewayOnboarding;
  /** The mock gateway when the provider is `mock` (simulation and tests); otherwise null. */
  readonly mock: MockPaymentGateway | null;
}

/** Builds the gateway, resolver and onboarding adapter for the configured provider. */
export function createGatewaySetup(input: {
  readonly provider: GatewayProvider;
  readonly credentials: GatewayCredentials;
  readonly clock: Clock;
  readonly fetch?: FetchLike | undefined;
  /** Unique mock ids for wiring that builds a module per request (see `MockGatewayState`). */
  readonly mockIdSuffix?: (() => string) | undefined;
}): GatewaySetup {
  const { provider, credentials } = input;
  if (provider === 'mock') {
    const mock = new MockPaymentGateway(
      input.clock,
      new MockGatewayState(input.clock, input.mockIdSuffix ?? null),
    );
    return {
      resolver: new DefaultGatewayResolver(
        'mock',
        mock,
        credentials,
        new RazorpayWebhookParser('mock'),
        () => mock,
      ),
      onboarding: new MockGatewayOnboarding(mock.state),
      mock,
    };
  }
  if (provider === 'stripe') {
    const stripe = new StripeGateway();
    return {
      resolver: new DefaultGatewayResolver(
        'stripe',
        stripe,
        credentials,
        new StripeWebhookParser(),
        () => stripe,
      ),
      onboarding: new StripeOnboarding(),
      mock: null,
    };
  }
  const keys = credentials.platform();
  const fetch = input.fetch;
  if (keys === null || fetch === undefined) {
    throw new Error('razorpay needs platform keys and a fetch implementation');
  }
  const build = (k: GatewayKeys) =>
    new RazorpayGateway({ keyId: k.keyId, keySecret: k.keySecret, fetch });
  return {
    resolver: new DefaultGatewayResolver(
      'razorpay',
      build(keys),
      credentials,
      new RazorpayWebhookParser('razorpay'),
      build,
    ),
    onboarding: new RazorpayOnboarding({ keyId: keys.keyId, keySecret: keys.keySecret, fetch }),
    mock: null,
  };
}
