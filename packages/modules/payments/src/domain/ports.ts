import {
  type AsyncResult,
  type CustomerId,
  type Money,
  type OrganizationId,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import {
  type GatewayProvider,
  type MismatchKind,
  type PaymentFlow,
  type PaymentReferenceType,
  type PaymentStatus,
  type WebhookEventStatus,
} from './constants';
import { type GatewayAccount } from './gateway-account';
import {
  type DateWindow,
  type GatewaySettlement,
  type PaymentGateway,
  type WebhookParser,
} from './gateway';
import { type GatewaySubscription } from './gateway-subscription';
import {
  type BillingInvoiceId,
  type BillingSubscriptionId,
  type InvoiceId,
  type PaymentId,
  type PaymentLinkId,
  type ReconciliationRunId,
  type TransferId,
  type WebhookEventId,
} from './ids';
import { type Payment } from './payment';
import { type PaymentLink } from './payment-link';
import {
  type LedgerEntry,
  type MismatchDraft,
  type ReconciliationMismatch,
  type ReconciliationRun,
} from './reconciliation';
import { type RefundProps } from './refund';
import { type RefundRequest, type RefundSettlement } from './refunds';
import { type Settlement } from './settlement';
import { type Transfer } from './transfer';
import {
  type WebhookEnvelope,
  type WebhookEventRecord,
  type WebhookOutcome,
} from './webhook-event';

/** Who issued a write, for audit columns and the outbox envelope. */
export interface CommandMeta {
  readonly actorId: UserId | null;
  readonly correlationId: string;
}

export interface PaymentListQuery {
  readonly organizationId: OrganizationId;
  readonly status?: PaymentStatus | undefined;
  readonly flow?: PaymentFlow | undefined;
  readonly referenceType?: PaymentReferenceType | undefined;
  readonly referenceId?: string | undefined;
  readonly customerId?: CustomerId | undefined;
  readonly page: PageRequest;
}

export interface PaymentWriteResult {
  readonly payment: Payment;
  readonly refund: RefundProps | null;
  /** False when the write was a repeat (same idempotency key, same gateway answer). */
  readonly changed: boolean;
}

/**
 * Payments and their refunds. Event-producing writes append their events in the same unit of work
 * (ADR-0051): `payments_*` SQL functions in production, the in-memory store's publisher in tests.
 */
export interface PaymentRepository {
  findById(id: PaymentId): AsyncResult<Payment | null>;
  findByIdempotencyKey(organizationId: OrganizationId, key: string): AsyncResult<Payment | null>;
  /** Newest first, keyset on `(created_at, id)`. */
  list(query: PaymentListQuery): AsyncResult<Page<Payment>>;
  /** A signed-in customer's own payments: rows of customer records linked to the user. */
  listForCustomer(userId: UserId, page: PageRequest): AsyncResult<Page<Payment>>;
  /**
   * Idempotent insert (`payments_create_order`): a repeated `(organization, idempotency key)` returns
   * the stored payment with `created: false`. `onBehalfOfCustomer` routes the write through the
   * service role after the use case proved the customer owns the reference (ADR-0074 pattern).
   */
  create(
    command: CommandMeta & { readonly payment: Payment; readonly onBehalfOfCustomer: boolean },
  ): AsyncResult<{ readonly payment: Payment; readonly created: boolean }>;
  /** Reserves a refund under the payment's row lock (`payments_record_refund`). */
  reserveRefund(
    command: CommandMeta & { readonly paymentId: PaymentId; readonly request: RefundRequest },
  ): AsyncResult<PaymentWriteResult>;
  /** Records the gateway's answer (`payments_settle_refund`); processed refunds emit `PaymentRefunded`. */
  settleRefund(
    command: CommandMeta & { readonly paymentId: PaymentId; readonly settlement: RefundSettlement },
  ): AsyncResult<PaymentWriteResult>;
  /** `CustomerMerged`: moves the losers' payments to the survivor; returns how many moved. */
  reassignCustomers(
    command: CommandMeta & {
      readonly organizationId: OrganizationId;
      readonly survivor: CustomerId;
      readonly losers: readonly CustomerId[];
    },
  ): AsyncResult<number>;
}

export interface WebhookEventListQuery {
  readonly provider?: GatewayProvider | undefined;
  readonly status?: WebhookEventStatus | undefined;
  readonly eventType?: string | undefined;
  readonly page: PageRequest;
}

/** `payment_events`: every webhook stored, then applied, in one transaction. */
export interface PaymentEventStore {
  /**
   * Stores the event and applies it (`payments_apply_webhook`). A provider event id seen before is
   * `duplicate` (no-op) once processed; a parked one is processed again.
   */
  apply(envelope: WebhookEnvelope): AsyncResult<WebhookOutcome>;
  findById(id: WebhookEventId): AsyncResult<WebhookEventRecord | null>;
  list(query: WebhookEventListQuery): AsyncResult<Page<WebhookEventRecord>>;
  /** Parked events with fewer than `maxAttempts` attempts, oldest first. */
  listParked(limit: number, maxAttempts: number): AsyncResult<readonly WebhookEventRecord[]>;
}

export interface NewPaymentLink {
  readonly id: PaymentLinkId;
  readonly invoiceId: InvoiceId;
  readonly gatewayLinkId: string;
  readonly shortUrl: string;
  readonly expiresAt: Date | null;
}

export interface PaymentLinkRepository {
  /** Inserts the link and its `created` payment together (`payments_create_link`); idempotent by key. */
  create(
    command: CommandMeta & { readonly link: NewPaymentLink; readonly payment: Payment },
  ): AsyncResult<{
    readonly link: PaymentLink;
    readonly payment: Payment;
    readonly created: boolean;
  }>;
  findById(id: PaymentLinkId): AsyncResult<PaymentLink | null>;
  findByPayment(paymentId: PaymentId): AsyncResult<PaymentLink | null>;
  listByInvoice(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<readonly PaymentLink[]>;
  /** Marks the link cancelled and abandons its open payment (`payments_cancel_link`). */
  cancel(command: CommandMeta & { readonly linkId: PaymentLinkId }): AsyncResult<PaymentLink>;
}

export interface GatewayAccountRepository {
  find(organizationId: OrganizationId): AsyncResult<GatewayAccount | null>;
  /**
   * Server-side read for checkout, used only after the use case authorized the payer: a customer
   * paying their own invoice may not read the account under RLS (the adapter uses the service role).
   */
  findForCheckout(organizationId: OrganizationId): AsyncResult<GatewayAccount | null>;
  /**
   * Onboarding results are server-held: insert (`expectedVersion` null) or optimistic update through
   * the service role (`payments_save_gateway_account`), after the use case checked `billing.manage`.
   */
  save(
    account: GatewayAccount,
    expectedVersion: number | null,
    meta: CommandMeta,
  ): AsyncResult<GatewayAccount>;
  /** The UPI profile a billing manager changes themselves (`payments_update_collection_profile`). */
  updateProfile(
    organizationId: OrganizationId,
    profile: { readonly upiVpa: string | null; readonly payeeName: string | null },
    expectedVersion: number,
    meta: CommandMeta,
  ): AsyncResult<GatewayAccount>;
}

export interface TransferRepository {
  findByPayment(paymentId: PaymentId): AsyncResult<Transfer | null>;
  /** One transfer per payment: a repeat returns the stored one with `created: false`. */
  reserve(
    transfer: Transfer,
    meta: CommandMeta,
  ): AsyncResult<{ readonly transfer: Transfer; readonly created: boolean }>;
  complete(
    command: CommandMeta & {
      readonly transferId: TransferId;
      readonly gatewayTransferId: string | null;
      readonly status: Transfer['status'];
      readonly processedAt: Date | null;
      readonly failureReason: string | null;
    },
  ): AsyncResult<Transfer>;
}

export interface GatewaySubscriptionRepository {
  /** The organization's most recent autopay mandate. */
  findLatest(organizationId: OrganizationId): AsyncResult<GatewaySubscription | null>;
  save(subscription: GatewaySubscription, meta: CommandMeta): AsyncResult<GatewaySubscription>;
}

export interface MismatchListQuery {
  readonly runId?: ReconciliationRunId | undefined;
  readonly organizationId?: OrganizationId | undefined;
  readonly kind?: MismatchKind | undefined;
  readonly page: PageRequest;
}

export interface ReconciliationReportRepository {
  /** Upserts the run for `(provider, run date)` and replaces its mismatches (`payments_save_reconciliation`). */
  save(
    run: ReconciliationRun,
    mismatches: readonly MismatchDraft[],
    meta: CommandMeta,
  ): AsyncResult<ReconciliationRun>;
  listRuns(query: {
    readonly provider?: GatewayProvider | undefined;
    readonly page: PageRequest;
  }): AsyncResult<Page<ReconciliationRun>>;
  listMismatches(query: MismatchListQuery): AsyncResult<Page<ReconciliationMismatch>>;
}

/** Our side of reconciliation: captured payments in the window plus the sales receipt check. */
export interface ReconciliationLedgerSource {
  entries(provider: GatewayProvider, window: DateWindow): AsyncResult<readonly LedgerEntry[]>;
}

export interface SettlementRepository {
  upsert(
    provider: GatewayProvider,
    organizationId: OrganizationId | null,
    settlements: readonly GatewaySettlement[],
    meta: CommandMeta,
  ): AsyncResult<number>;
  list(query: {
    readonly organizationId: OrganizationId | null;
    readonly page: PageRequest;
  }): AsyncResult<Page<Settlement>>;
}

/** What payments needs to know about a sales invoice before collecting money for it. */
export interface PayableInvoice {
  readonly organizationId: OrganizationId;
  readonly invoiceId: InvoiceId;
  readonly invoiceNumber: string | null;
  readonly customerId: CustomerId | null;
  readonly customerName: string | null;
  readonly customerPhone: string | null;
  readonly customerEmail: string | null;
  /** Issued (or partially paid, overdue) and not void: money may be collected. */
  readonly payable: boolean;
  readonly outstanding: Money;
}

/**
 * Port onto the sales module's invoice queries (`@pravah/sales`). The member read runs under the
 * member's RLS (`invoice.view`); the customer read sees only invoices of records linked to the user,
 * so finding the invoice there proves ownership.
 */
export interface InvoiceOutstandingReader {
  findForOrganization(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<PayableInvoice | null>;
  findForCustomer(
    userId: UserId,
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<PayableInvoice | null>;
}

export interface PayableBillingInvoice {
  readonly id: BillingInvoiceId;
  readonly organizationId: OrganizationId;
  readonly subscriptionId: BillingSubscriptionId;
  readonly number: string;
  readonly status: 'draft' | 'due' | 'paid' | 'void';
  readonly total: Money;
}

/** Port onto billing-plans' platform invoices (`@pravah/billing-plans`). */
export interface BillingInvoiceReader {
  find(
    organizationId: OrganizationId,
    id: BillingInvoiceId,
  ): AsyncResult<PayableBillingInvoice | null>;
}

/**
 * Port onto platform-admin's `RecordJobRun` (every scheduled job records its runs in `admin_jobs`).
 * The edge-functions composition root wires the real recorder; tests use the in-memory one.
 */
export interface JobRunRecorder {
  start(name: string, meta: Readonly<Record<string, unknown>>): AsyncResult<string>;
  finish(
    runId: string,
    name: string,
    outcome: 'ok' | 'failed',
    error: string | null,
    meta: Readonly<Record<string, unknown>>,
  ): AsyncResult<void>;
}

export interface GatewayKeys {
  readonly keyId: string;
  readonly keySecret: string;
  readonly webhookSecret: string;
}

/** Platform keys come from the environment; connected organizations' keys from the vault. */
export interface GatewayCredentials {
  platform(): GatewayKeys | null;
  forOrganization(organizationId: OrganizationId): AsyncResult<GatewayKeys | null>;
  /** Stores a connected organization's keys; returns the reference kept in `gateway_accounts`. */
  saveForOrganization(organizationId: OrganizationId, keys: GatewayKeys): AsyncResult<string>;
}

/** Picks the gateway for a payment: the platform account, or a connected organization's own. */
export interface GatewayResolver {
  readonly provider: GatewayProvider;
  platform(): PaymentGateway;
  forAccount(account: GatewayAccount | null): AsyncResult<PaymentGateway>;
  /** The secret webhooks are signed with: the platform's, or a connected organization's. */
  webhookSecret(organizationId: OrganizationId | null): AsyncResult<string>;
  parser(): WebhookParser;
}
