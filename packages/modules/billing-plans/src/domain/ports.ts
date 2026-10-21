import {
  type AsyncResult,
  type LimitKey,
  type Money,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type BillingCycle } from './billing-cycle';
import {
  type BillingInvoice,
  type BillingInvoiceId,
  type FileId,
  type PaymentId,
  type SubscriptionId,
} from './billing-invoice';
import { type Plan, type PlanCode } from './plan';
import { type Proration } from './proration';
import { type Subscription } from './subscription';
import { type PlanChangeKind } from './subscription-plan-change';
import { type RenewalKind } from './subscription-renewal';
import { type UsageCounts } from './usage-meter';

export interface PlanRepository {
  findByCode(code: PlanCode): AsyncResult<Plan | null>;
  /** Public plans in `sortOrder`, for sign-up and upgrade prompts. */
  listPublic(): AsyncResult<readonly Plan[]>;
  /** Every plan, for the platform admin. */
  listAll(): AsyncResult<readonly Plan[]>;
  /** Creates (`expectedVersion` null) or updates a plan with its features and limits atomically. */
  save(plan: Plan, expectedVersion: number | null): AsyncResult<Plan>;
}

/** Who issued a command, for `subscription_events.actor` and the outbox envelope. */
export interface CommandMeta {
  readonly actorId: UserId | null;
  readonly correlationId: string;
}

export interface StartSubscriptionCommand extends CommandMeta {
  readonly organizationId: OrganizationId;
  readonly planCode: PlanCode;
  readonly trialPlanCode: PlanCode | null;
  readonly billingCycle: BillingCycle;
}

export interface ChangePlanCommand extends CommandMeta {
  readonly organizationId: OrganizationId;
  readonly planCode: PlanCode;
  readonly immediate: boolean;
  readonly expectedVersion: number | null;
}

export interface CancelSubscriptionCommand extends CommandMeta {
  readonly organizationId: OrganizationId;
  readonly expectedVersion: number | null;
}

export interface RenewSubscriptionCommand extends CommandMeta {
  readonly subscriptionId: SubscriptionId;
}

export interface MarkPastDueCommand extends CommandMeta {
  readonly organizationId: OrganizationId;
  readonly graceDays: number;
}

export interface RecoverSubscriptionCommand extends CommandMeta {
  readonly organizationId: OrganizationId;
}

export interface AdminOverrideCommand extends CommandMeta {
  readonly organizationId: OrganizationId;
  readonly planCode: PlanCode;
  readonly reason: string;
  readonly billingCycle: BillingCycle | null;
}

export interface SubscriptionWriteResult {
  readonly subscription: Subscription;
  readonly invoice: BillingInvoice | null;
  /** False when the command was a no-op (for example dunning on an already past-due subscription). */
  readonly changed: boolean;
}

export interface ChangePlanResult extends SubscriptionWriteResult {
  readonly kind: PlanChangeKind;
  readonly proration: Proration | null;
}

export interface RenewSubscriptionResult extends SubscriptionWriteResult {
  readonly kind: RenewalKind;
}

/**
 * Reads plus the subscription commands. Each command is one atomic unit of work (the SQL function of
 * the same name in production; the aggregate plus the in-memory bus in tests): snapshot, change log,
 * invoice and events are persisted together or not at all.
 */
export interface SubscriptionRepository {
  findByOrganization(organizationId: OrganizationId): AsyncResult<Subscription | null>;
  findById(id: SubscriptionId): AsyncResult<Subscription | null>;
  /** Subscriptions the renewal job must look at: trial ended, period ended or grace ran out. */
  listDue(now: Date, limit: number): AsyncResult<readonly Subscription[]>;
  start(command: StartSubscriptionCommand): AsyncResult<SubscriptionWriteResult>;
  changePlan(command: ChangePlanCommand): AsyncResult<ChangePlanResult>;
  cancel(command: CancelSubscriptionCommand): AsyncResult<SubscriptionWriteResult>;
  renew(command: RenewSubscriptionCommand): AsyncResult<RenewSubscriptionResult>;
  markPastDue(command: MarkPastDueCommand): AsyncResult<SubscriptionWriteResult>;
  recover(command: RecoverSubscriptionCommand): AsyncResult<SubscriptionWriteResult>;
  adminOverride(command: AdminOverrideCommand): AsyncResult<SubscriptionWriteResult>;
}

export interface RecordPlatformPaymentCommand extends CommandMeta {
  readonly organizationId: OrganizationId;
  /** The invoice, or null to settle the oldest due invoice of the subscription. */
  readonly invoiceId: BillingInvoiceId | null;
  readonly subscriptionId: SubscriptionId | null;
  readonly paymentId: PaymentId;
  readonly amount: Money;
  readonly paidAt: Date;
}

export interface RecordPlatformPaymentResult {
  readonly invoice: BillingInvoice;
  /** False when the same payment was already applied (at-least-once delivery). */
  readonly changed: boolean;
  /** True when the subscription left dunning because of this payment. */
  readonly subscriptionRecovered: boolean;
}

export interface BillingInvoiceRepository {
  findById(id: BillingInvoiceId): AsyncResult<BillingInvoice | null>;
  listByOrganization(
    organizationId: OrganizationId,
    limit: number,
  ): AsyncResult<readonly BillingInvoice[]>;
  /** Marks the invoice paid and ends dunning on its subscription, atomically. */
  recordPayment(command: RecordPlatformPaymentCommand): AsyncResult<RecordPlatformPaymentResult>;
  /**
   * Links the rendered PDF once the files module produced it.
   * TODO(later-platform-invoice-pdf): the PDF job that calls this ships with the files module.
   */
  attachPdf(id: BillingInvoiceId, fileId: FileId): AsyncResult<BillingInvoice>;
}

/** Live counts behind usage meters: SQL counts in production, configured numbers in tests. */
export interface UsageCounterSource {
  counts(organizationId: OrganizationId, keys?: readonly LimitKey[]): AsyncResult<UsageCounts>;
}

/** Lets the `SubscriptionChanged` handler drop a cached entitlement snapshot. */
export interface EntitlementCache {
  invalidate(organizationId: OrganizationId): void;
}

/** Appends `PlanLimitReached` for other modules that just returned `LIMIT_EXCEEDED`. */
export interface PlanLimitReporter {
  report(input: {
    readonly organizationId: OrganizationId;
    readonly limitKey: LimitKey;
    readonly limit: number;
    readonly used: number;
    readonly actorId: UserId | null;
    readonly correlationId: string;
  }): AsyncResult<void>;
}
