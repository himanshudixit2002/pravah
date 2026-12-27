import {
  CryptoIdGenerator,
  ok,
  systemClock,
  type Clock,
  type DomainError,
  type EntitlementService,
  type IdGenerator,
  type Result,
} from '@pravah/kernel';
import {
  type BillingInvoiceReader,
  type InvoiceOutstandingReader,
  type JobRunRecorder,
} from '../../domain/ports';
import { resolvePaymentsConfig, type PaymentsRuntimeConfig } from '../config/env';
import { createPaymentsModule, type PaymentsModule } from '../factories';
import { type FetchLike } from '../razorpay/http';
import {
  SupabaseGatewayAccountRepository,
  SupabaseGatewayCredentials,
  SupabaseGatewaySubscriptionRepository,
  SupabaseTransferRepository,
} from './account-repositories';
import { asPaymentsDb, type PaymentsDbInput } from './client';
import { SupabasePaymentEventStore } from './event-store';
import { SupabasePaymentLinkRepository } from './link-repository';
import { SupabasePaymentRepository } from './payment-repository';
import {
  SupabaseReconciliationLedgerSource,
  SupabaseReconciliationReportRepository,
  SupabaseSettlementRepository,
} from './reconciliation-repositories';

export interface SupabasePaymentsOptions {
  /** The request-scoped client (a member or customer session); the service role in the worker. */
  readonly client: PaymentsDbInput;
  /** The service role, held by the server composition root only (webhooks, onboarding writes, jobs). */
  readonly serviceClient: PaymentsDbInput;
  /** Validated environment (`paymentsEnvSchema`), or an already resolved configuration. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly runtime?: PaymentsRuntimeConfig;
  /** Required for Razorpay (the platform's `fetch`). */
  readonly fetch?: FetchLike;
  /** The sales module's invoice queries (`@pravah/sales`). */
  readonly invoices: InvoiceOutstandingReader;
  /** Platform invoices (`BillingPlansInvoiceReader` over billing-plans' repository). */
  readonly billingInvoices: BillingInvoiceReader;
  readonly entitlements: EntitlementService;
  /** Platform-admin's `RecordJobRun` behind the port. */
  readonly jobs: JobRunRecorder;
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
}

/**
 * Production wiring over `asPaymentsDb(createClient(...))`. Event-producing writes are SQL functions
 * that append to the outbox themselves (ADR-0051), so nothing here publishes events.
 */
export function createSupabasePayments(
  options: SupabasePaymentsOptions,
): Result<PaymentsModule, DomainError> {
  const runtime =
    options.runtime === undefined ? resolvePaymentsConfig(options.env ?? {}) : ok(options.runtime);
  if (!runtime.ok) return runtime;
  const db = asPaymentsDb(options.client);
  const serviceDb = asPaymentsDb(options.serviceClient);
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new CryptoIdGenerator();
  return ok(
    createPaymentsModule({
      payments: new SupabasePaymentRepository(db, serviceDb),
      events: new SupabasePaymentEventStore(serviceDb),
      links: new SupabasePaymentLinkRepository(db),
      accounts: new SupabaseGatewayAccountRepository(db, serviceDb),
      transfers: new SupabaseTransferRepository(serviceDb),
      subscriptions: new SupabaseGatewaySubscriptionRepository(db),
      reconciliation: new SupabaseReconciliationReportRepository(db),
      ledger: new SupabaseReconciliationLedgerSource(db),
      settlements: new SupabaseSettlementRepository(db),
      invoices: options.invoices,
      billingInvoices: options.billingInvoices,
      entitlements: options.entitlements,
      jobs: options.jobs,
      ids,
      provider: runtime.value.provider,
      credentials: new SupabaseGatewayCredentials(runtime.value.credentials, serviceDb),
      clock,
      config: runtime.value.settings,
      fetch: options.fetch,
      mockIdSuffix: () => ids.next().replaceAll('-', '').slice(0, 14),
    }),
  );
}
