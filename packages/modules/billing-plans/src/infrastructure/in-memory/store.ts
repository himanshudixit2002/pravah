import { SubscriptionChanged, type EventPublisher } from '@pravah/events';
import {
  ok,
  type AsyncResult,
  type Clock,
  type IdGenerator,
  type OrganizationId,
} from '@pravah/kernel';
import { fiscalYearLabel } from '../../domain/billing-cycle';
import {
  PLATFORM_INVOICE_PREFIX,
  voidInvoice,
  type BillingInvoice,
  type BillingInvoiceDraft,
  type BillingInvoiceId,
  type SubscriptionId,
} from '../../domain/billing-invoice';
import { defaultPlans } from '../../domain/default-plans';
import { type Plan, type PlanCode } from '../../domain/plan';
import { type CommandMeta } from '../../domain/ports';
import { Subscription } from '../../domain/subscription';
import {
  subscriptionChangedPayload,
  type SubscriptionChange,
} from '../../domain/subscription-change';
import { type SubscriptionProps } from '../../domain/subscription-props';

/** A persisted `subscription_events` row. */
export interface StoredSubscriptionChange extends SubscriptionChange {
  readonly id: string;
  readonly subscriptionId: SubscriptionId;
  readonly organizationId: OrganizationId;
}

export interface InMemoryBillingStoreOptions {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly publisher: EventPublisher;
  readonly plans?: readonly Plan[];
}

export interface CommittedSubscription {
  readonly subscription: Subscription;
  readonly invoice: BillingInvoice | null;
  readonly changed: boolean;
}

/**
 * The in-memory "database" shared by the in-memory adapters. `commit` plays the role of the SQL
 * functions: it writes the snapshot, the change log and the invoice, and publishes the events, all at
 * once, so use cases behave the same against this store and against Postgres.
 */
export class InMemoryBillingStore {
  readonly plans = new Map<PlanCode, Plan>();
  readonly subscriptions = new Map<SubscriptionId, SubscriptionProps>();
  readonly changes: StoredSubscriptionChange[] = [];
  readonly invoices = new Map<BillingInvoiceId, BillingInvoice>();
  private readonly sequences = new Map<string, number>();
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly publisher: EventPublisher;

  constructor(options: InMemoryBillingStoreOptions) {
    this.clock = options.clock;
    this.ids = options.ids;
    this.publisher = options.publisher;
    for (const plan of options.plans ?? defaultPlans()) this.plans.set(plan.code, plan);
  }

  subscriptionOf(organizationId: OrganizationId): SubscriptionProps | null {
    for (const props of this.subscriptions.values()) {
      if (props.organizationId === organizationId) return props;
    }
    return null;
  }

  /** `PRV/<fiscal year>/<0001>`: the same series `app.next_document_number` keeps per organization. */
  nextInvoiceNumber(organizationId: OrganizationId, at: Date): string {
    const fiscalYear = fiscalYearLabel(at);
    const key = `${organizationId}:${fiscalYear}`;
    const next = (this.sequences.get(key) ?? 0) + 1;
    this.sequences.set(key, next);
    return `${PLATFORM_INVOICE_PREFIX}/${fiscalYear}/${String(next).padStart(4, '0')}`;
  }

  insertInvoice(draft: BillingInvoiceDraft, at: Date): BillingInvoice {
    const invoice: BillingInvoice = {
      ...draft,
      id: this.ids.next<'BillingInvoiceId'>(),
      number: this.nextInvoiceNumber(draft.organizationId, at),
      status: 'due',
      paidAt: null,
      paymentId: null,
      pdfFileId: null,
      createdAt: at,
      version: 1,
    };
    this.invoices.set(invoice.id, invoice);
    return invoice;
  }

  /** Voids every due invoice of a subscription (what `billing_start_subscription` does when a start becomes a trial). */
  voidDueInvoices(subscriptionId: SubscriptionId): void {
    for (const invoice of this.invoices.values()) {
      if (invoice.subscriptionId !== subscriptionId || invoice.status !== 'due') continue;
      const voided = voidInvoice(invoice);
      if (voided.ok) this.invoices.set(invoice.id, voided.value);
    }
  }

  /** Persists an aggregate with its pending changes, invoice and events; bumps the version when it changed. */
  async commit(
    subscription: Subscription,
    invoiceDraft: BillingInvoiceDraft | null,
    meta: CommandMeta,
    isNew: boolean,
  ): AsyncResult<CommittedSubscription> {
    const now = this.clock.now();
    const changes = subscription.pullChanges();
    const snapshot = subscription.snapshot();
    const changed = isNew || changes.length > 0;
    const stored: SubscriptionProps = {
      ...snapshot,
      version: isNew ? 1 : snapshot.version + (changed ? 1 : 0),
      updatedAt: changed ? now : snapshot.updatedAt,
    };
    this.subscriptions.set(stored.id, stored);
    for (const change of changes) {
      this.changes.push({
        ...change,
        id: this.ids.next(),
        subscriptionId: stored.id,
        organizationId: stored.organizationId,
      });
    }
    const invoice = invoiceDraft === null ? null : this.insertInvoice(invoiceDraft, now);
    const events = changes
      .filter((change) => change.notifies)
      .map((change) =>
        SubscriptionChanged.create(subscriptionChangedPayload(stored, change), {
          id: this.ids.next(),
          occurredAt: now,
          organizationId: stored.organizationId,
          actorId: meta.actorId,
          correlationId: meta.correlationId,
        }),
      );
    if (events.length > 0) await this.publisher.publish(events);
    return ok({ subscription: Subscription.rehydrate(stored), invoice, changed });
  }

  reset(): void {
    this.subscriptions.clear();
    this.changes.length = 0;
    this.invoices.clear();
    this.sequences.clear();
  }
}
