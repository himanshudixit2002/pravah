import { type EventPublisher } from '@pravah/events';
import {
  unlimitedEntitlements,
  type Clock,
  type EntitlementService,
  type IdGenerator,
} from '@pravah/kernel';
import {
  DEFAULT_PAYMENTS_CONFIG,
  type PaymentsConfig,
  type PaymentsDeps,
} from '../application/deps';
import { createPaymentsApplication, type PaymentsApplication } from '../application/module';
import { type GatewayProvider } from '../domain/constants';
import { type WebhookVerifier } from '../domain/gateway';
import { type GatewayCredentials } from '../domain/ports';
import { HmacSha256WebhookVerifier } from './crypto/hmac-webhook-verifier';
import { type MockPaymentGateway } from './gateways/mock-gateway';
import { MockWebhookSimulator } from './gateways/mock-webhooks';
import { createGatewaySetup, type GatewaySetup } from './gateways/resolver';
import {
  InMemoryBillingInvoiceReader,
  InMemoryGatewayAccountRepository,
  InMemoryGatewayCredentials,
  InMemoryGatewaySubscriptionRepository,
  InMemoryInvoiceOutstandingReader,
  InMemoryJobRunRecorder,
  InMemoryPaymentEventStore,
  InMemoryPaymentLinkRepository,
  InMemoryPaymentRepository,
  InMemoryPaymentsStore,
  InMemoryReconciliationLedgerSource,
  InMemoryReconciliationReportRepository,
  InMemorySettlementRepository,
  InMemoryTransferRepository,
} from './in-memory';
import { type FetchLike } from './razorpay/http';

export interface PaymentsModule extends PaymentsApplication {
  readonly deps: PaymentsDeps;
  /** The mock gateway and its webhook simulator when the provider is `mock`. */
  readonly mock: {
    readonly gateway: MockPaymentGateway;
    readonly simulator: MockWebhookSimulator;
  } | null;
}

/** Repositories and readers; the gateway side is chosen from `provider` and `credentials`. */
export type PaymentsModuleDeps = Omit<
  PaymentsDeps,
  'gateways' | 'onboarding' | 'simulator' | 'credentials' | 'config' | 'verifier'
> & {
  readonly provider: GatewayProvider;
  readonly credentials: GatewayCredentials;
  readonly clock: Clock;
  readonly config?: Partial<PaymentsConfig> | undefined;
  readonly fetch?: FetchLike | undefined;
  /** Unique (not sequential) mock gateway ids: production wiring builds a module per request. */
  readonly mockIdSuffix?: (() => string) | undefined;
  readonly verifier?: WebhookVerifier | undefined;
  /** Replaces the provider's gateway setup (tests drive Razorpay through a fake API). */
  readonly gatewaySetup?: GatewaySetup | undefined;
};

/**
 * Composition: picks the gateway adapter for `provider` (`mock` | `razorpay` | `stripe`), wires the
 * webhook verifier, the mock simulator (development only) and every use case, query and handler.
 */
export function createPaymentsModule(deps: PaymentsModuleDeps): PaymentsModule {
  const config: PaymentsConfig = { ...DEFAULT_PAYMENTS_CONFIG, ...deps.config };
  const verifier = deps.verifier ?? new HmacSha256WebhookVerifier();
  const setup =
    deps.gatewaySetup ??
    createGatewaySetup({
      provider: deps.provider,
      credentials: deps.credentials,
      clock: deps.clock,
      fetch: deps.fetch,
      mockIdSuffix: deps.mockIdSuffix,
    });
  const webhookSecret = deps.credentials.platform()?.webhookSecret ?? '';
  const simulator =
    setup.mock === null ? null : new MockWebhookSimulator(setup.mock, webhookSecret, verifier);
  const full: PaymentsDeps = {
    payments: deps.payments,
    events: deps.events,
    links: deps.links,
    accounts: deps.accounts,
    transfers: deps.transfers,
    subscriptions: deps.subscriptions,
    reconciliation: deps.reconciliation,
    ledger: deps.ledger,
    settlements: deps.settlements,
    invoices: deps.invoices,
    billingInvoices: deps.billingInvoices,
    entitlements: deps.entitlements,
    jobs: deps.jobs,
    ids: deps.ids,
    gateways: setup.resolver,
    onboarding: setup.onboarding,
    credentials: deps.credentials,
    verifier,
    simulator,
    config,
  };
  return {
    ...createPaymentsApplication(full, deps.clock),
    deps: full,
    mock: setup.mock === null || simulator === null ? null : { gateway: setup.mock, simulator },
  };
}

export interface InMemoryPaymentsOptions {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly publisher: EventPublisher;
  readonly provider?: 'mock' | 'stripe';
  readonly config?: Partial<PaymentsConfig>;
  readonly entitlements?: EntitlementService;
  readonly webhookSecret?: string;
  readonly gatewaySetup?: GatewaySetup;
}

export interface InMemoryPayments extends PaymentsModule {
  readonly fakes: {
    readonly store: InMemoryPaymentsStore;
    readonly invoices: InMemoryInvoiceOutstandingReader;
    readonly billingInvoices: InMemoryBillingInvoiceReader;
    readonly jobs: InMemoryJobRunRecorder;
    readonly credentials: InMemoryGatewayCredentials;
  };
}

export const IN_MEMORY_WEBHOOK_SECRET = 'pravah-in-memory-webhook-secret';

/** The whole module on in-memory adapters and the mock gateway, for tests, demos and other modules. */
export function createInMemoryPayments(options: InMemoryPaymentsOptions): InMemoryPayments {
  const store = new InMemoryPaymentsStore(options);
  const invoices = new InMemoryInvoiceOutstandingReader();
  const billingInvoices = new InMemoryBillingInvoiceReader();
  const jobs = new InMemoryJobRunRecorder();
  const provider = options.provider ?? 'mock';
  const credentials = new InMemoryGatewayCredentials(
    provider === 'mock'
      ? {
          keyId: 'rzp_test_mock',
          keySecret: '',
          webhookSecret: options.webhookSecret ?? IN_MEMORY_WEBHOOK_SECRET,
        }
      : null,
  );
  const module = createPaymentsModule({
    payments: new InMemoryPaymentRepository(store),
    events: new InMemoryPaymentEventStore(store),
    links: new InMemoryPaymentLinkRepository(store),
    accounts: new InMemoryGatewayAccountRepository(store),
    transfers: new InMemoryTransferRepository(store),
    subscriptions: new InMemoryGatewaySubscriptionRepository(store),
    reconciliation: new InMemoryReconciliationReportRepository(store),
    ledger: new InMemoryReconciliationLedgerSource(store),
    settlements: new InMemorySettlementRepository(store),
    invoices,
    billingInvoices,
    entitlements: options.entitlements ?? unlimitedEntitlements,
    jobs,
    ids: options.ids,
    provider,
    credentials,
    clock: options.clock,
    config: { simulationEnabled: provider === 'mock', ...options.config },
    gatewaySetup: options.gatewaySetup,
  });
  return { ...module, fakes: { store, invoices, billingInvoices, jobs, credentials } };
}
