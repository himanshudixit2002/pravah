import { type EventPublisher } from '@pravah/events';
import {
  type Clock,
  type CustomerId,
  type IdGenerator,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type GatewayProvider } from '../../domain/constants';
import { type GatewayAccount } from '../../domain/gateway-account';
import { type GatewaySubscription } from '../../domain/gateway-subscription';
import {
  type GatewaySubscriptionId,
  type PaymentId,
  type PaymentLinkId,
  type ReconciliationRunId,
  type TransferId,
  type WebhookEventId,
} from '../../domain/ids';
import { type Payment } from '../../domain/payment';
import { type PaymentLink } from '../../domain/payment-link';
import { type PendingEvent } from '../../domain/pending-event';
import { type ReconciliationMismatch, type ReconciliationRun } from '../../domain/reconciliation';
import { type Settlement } from '../../domain/settlement';
import { type Transfer } from '../../domain/transfer';
import { type WebhookEventRecord } from '../../domain/webhook-event';
import { publishPending, type StampMeta } from '../stamp-events';

export interface InMemoryPaymentsStoreOptions {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly publisher: EventPublisher;
}

/**
 * Every table of the payments context in memory. Its adapters reproduce the SQL functions'
 * semantics (idempotent inserts, row-level invariants, events appended with the write), so the
 * contract suites can hold both implementations to the same behaviour.
 */
export class InMemoryPaymentsStore {
  readonly payments = new Map<PaymentId, Payment>();
  readonly events = new Map<WebhookEventId, WebhookEventRecord>();
  readonly links = new Map<PaymentLinkId, PaymentLink>();
  readonly accounts = new Map<OrganizationId, GatewayAccount>();
  readonly transfers = new Map<TransferId, Transfer>();
  readonly subscriptions = new Map<GatewaySubscriptionId, GatewaySubscription>();
  readonly runs = new Map<ReconciliationRunId, ReconciliationRun>();
  readonly mismatches: ReconciliationMismatch[] = [];
  readonly settlements = new Map<string, Settlement>();
  /** Customer records linked to platform users (`customers.user_id`), for the customer-side reads. */
  readonly customerUsers = new Map<CustomerId, UserId>();
  /** Gateway payment ids sales recorded as receipts; null when no sales ledger is wired. */
  salesReceipts: Set<string> | null = null;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  private readonly publisher: EventPublisher;

  constructor(options: InMemoryPaymentsStoreOptions) {
    this.clock = options.clock;
    this.ids = options.ids;
    this.publisher = options.publisher;
  }

  publish(events: readonly PendingEvent[], meta: StampMeta): Promise<void> {
    return publishPending(this.publisher, events, meta, this.ids, this.clock);
  }

  linkCustomer(customerId: CustomerId, userId: UserId): void {
    this.customerUsers.set(customerId, userId);
  }

  findByGatewayPayment(provider: GatewayProvider, gatewayPaymentId: string): Payment | undefined {
    return [...this.payments.values()].find(
      (p) => p.props.provider === provider && p.props.gatewayPaymentId === gatewayPaymentId,
    );
  }

  findByOrder(provider: GatewayProvider, gatewayOrderId: string | null): Payment | undefined {
    if (gatewayOrderId === null) return undefined;
    return [...this.payments.values()].find(
      (p) => p.props.provider === provider && p.props.gatewayOrderId === gatewayOrderId,
    );
  }

  findByKey(organizationId: OrganizationId, key: string): Payment | undefined {
    return [...this.payments.values()].find(
      (p) => p.props.organizationId === organizationId && p.props.idempotencyKey === key,
    );
  }

  linkOfPayment(paymentId: PaymentId): PaymentLink | undefined {
    return [...this.links.values()].find((l) => l.paymentId === paymentId);
  }
}
