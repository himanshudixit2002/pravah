import {
  CommonErrors,
  err,
  Money,
  ok,
  type DomainError,
  type EntitlementService,
  type FeatureKey,
  type IdGenerator,
  type Result,
} from '@pravah/kernel';
import { type z } from 'zod';
import { type AmountInput } from '../contracts/common';
import {
  type GatewayOnboarding,
  type PaymentSimulator,
  type WebhookVerifier,
} from '../domain/gateway';
import {
  type BillingInvoiceReader,
  type GatewayAccountRepository,
  type GatewayCredentials,
  type GatewayResolver,
  type GatewaySubscriptionRepository,
  type InvoiceOutstandingReader,
  type JobRunRecorder,
  type PaymentEventStore,
  type PaymentLinkRepository,
  type PaymentRepository,
  type ReconciliationLedgerSource,
  type ReconciliationReportRepository,
  type SettlementRepository,
  type TransferRepository,
} from '../domain/ports';

/** Behaviour switches, all chosen by the composition root from validated environment variables. */
export interface PaymentsConfig {
  /** Shown in checkout for platform billing, and for businesses without a payee name. */
  readonly checkoutName: string;
  readonly themeColor: string;
  /** Route collection fee the platform keeps from each transfer (ADR-0009), in basis points. */
  readonly platformFeeBasisPoints: bigint;
  /** `SimulateMockPayment` works only when this is true and the provider is the mock. */
  readonly simulationEnabled: boolean;
  readonly defaultLinkExpiryDays: number;
  /** Reconciliation days follow this offset from UTC (IST, +330, by default). */
  readonly timezoneOffsetMinutes: number;
}

export const DEFAULT_PAYMENTS_CONFIG: PaymentsConfig = {
  checkoutName: 'Pravah',
  themeColor: '#4F46E5',
  platformFeeBasisPoints: 0n,
  simulationEnabled: false,
  defaultLinkExpiryDays: 30,
  timezoneOffsetMinutes: 330,
};

/**
 * Connected mode (a business's own gateway account) is a Pro capability (ADR-0009). The kernel has no
 * dedicated feature key yet, so it is gated on the Pro-only `api_access` feature (ADR-0090).
 */
export const CONNECTED_COLLECTIONS_FEATURE: FeatureKey = 'api_access';

/** Everything the use cases need; the composition root supplies in-memory or Supabase adapters. */
export interface PaymentsDeps {
  readonly payments: PaymentRepository;
  readonly events: PaymentEventStore;
  readonly links: PaymentLinkRepository;
  readonly accounts: GatewayAccountRepository;
  readonly transfers: TransferRepository;
  readonly subscriptions: GatewaySubscriptionRepository;
  readonly reconciliation: ReconciliationReportRepository;
  readonly ledger: ReconciliationLedgerSource;
  readonly settlements: SettlementRepository;
  readonly gateways: GatewayResolver;
  readonly onboarding: GatewayOnboarding;
  readonly credentials: GatewayCredentials;
  readonly verifier: WebhookVerifier;
  readonly invoices: InvoiceOutstandingReader;
  readonly billingInvoices: BillingInvoiceReader;
  readonly entitlements: EntitlementService;
  readonly jobs: JobRunRecorder;
  /** The mock gateway in development; null otherwise. */
  readonly simulator: PaymentSimulator | null;
  readonly ids: IdGenerator;
  readonly config: PaymentsConfig;
}

/** Validates an input with its contract schema; failures are `VALIDATION_FAILED` with the issues. */
export function parseInput<S extends z.ZodType>(
  schema: S,
  input: unknown,
): Result<z.output<S>, DomainError> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.ValidationFailed({
      issues: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    }),
  );
}

export function moneyFromInput(input: AmountInput): Result<Money, DomainError> {
  try {
    return ok(Money.of(input.amount, input.currency));
  } catch (cause) {
    return err(CommonErrors.ValidationFailed({ field: 'amount', reason: String(cause) }));
  }
}
