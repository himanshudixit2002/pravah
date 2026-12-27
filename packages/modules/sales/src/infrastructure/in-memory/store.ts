import { EventCatalog, type EventDefinition, type EventPublisher } from '@pravah/events';
import { type IdGenerator } from '@pravah/kernel';
import { type z } from 'zod';
import { type CashSessionProps } from '../../domain/cash-session';
import { type ChallanProps } from '../../domain/challan';
import { type CreditNoteProps } from '../../domain/credit-note';
import { type PendingEvent } from '../../domain/events';
import { type InvoiceProps } from '../../domain/invoice';
import { type PaymentRecordProps } from '../../domain/payment-record';
import { type PendingOrder, type StockGateway, type WriteMeta } from '../../domain/ports';
import { type QuotationProps } from '../../domain/quotation';
import { type RecurringInvoiceProps } from '../../domain/recurring';
import { type ReminderKind } from '../../domain/reminders';
import { type SalesOrderProps } from '../../domain/sales-order';
import { defaultSalesSettings, formatDocumentNumber, type SalesSeries, type SalesSettings } from '../../domain/settings';

export interface StoredReminder {
  readonly organizationId: string;
  readonly invoiceId: string;
  readonly kind: ReminderKind;
  readonly sentOn: string;
  readonly channel: string | null;
}

/**
 * The in-memory database behind every in-memory adapter of this module. Units of work run
 * synchronously between awaits of the stock gateway, so each method is atomic for tests and
 * demos; aggregates are stored as props snapshots and rehydrated on read, so a caller mutating an
 * aggregate it loaded never changes stored state behind the repository's back.
 */
export class InMemorySalesStore {
  readonly invoices = new Map<string, InvoiceProps>();
  readonly payments = new Map<string, PaymentRecordProps>();
  readonly creditNotes = new Map<string, CreditNoteProps>();
  readonly quotations = new Map<string, QuotationProps>();
  readonly salesOrders = new Map<string, SalesOrderProps>();
  readonly challans = new Map<string, ChallanProps>();
  readonly recurring = new Map<string, RecurringInvoiceProps>();
  readonly cashSessions = new Map<string, CashSessionProps>();
  readonly pendingOrders = new Map<string, PendingOrder>();
  readonly reminders: StoredReminder[] = [];
  /** `${org}|${scope}|${key}` → the id of what the first request produced. */
  readonly idempotency = new Map<string, string>();
  /** customerId → userId of linked customer rows (customers module facts the lookups need). */
  readonly customerUsers = new Map<string, string>();
  readonly settings = new Map<string, SalesSettings>();
  private readonly counters = new Map<string, number>();

  constructor(
    readonly publisher: EventPublisher,
    readonly ids: IdGenerator,
    readonly stock: StockGateway,
    readonly defaultSettings: SalesSettings = defaultSalesSettings(),
  ) {}

  settingsOf(organizationId: string): SalesSettings {
    return this.settings.get(organizationId) ?? this.defaultSettings;
  }

  /** Gapless per (organization, series, fiscal year), like `app.next_document_number`. */
  nextNumber(organizationId: string, series: SalesSeries, fiscalYear: string): string {
    const key = `${organizationId}|${series}|${fiscalYear}`;
    const n = (this.counters.get(key) ?? 0) + 1;
    this.counters.set(key, n);
    return formatDocumentNumber(this.settingsOf(organizationId).series[series], fiscalYear, n);
  }

  idempotencyKey(organizationId: string, scope: string, key: string): string {
    return `${organizationId}|${scope}|${key}`;
  }

  /** Stamps and publishes events the way `app.append_event` does in SQL. */
  async publish(organizationId: string, meta: WriteMeta, events: readonly PendingEvent[]): Promise<void> {
    if (events.length === 0) return;
    await this.publisher.publish(
      events.map((e) =>
        (EventCatalog[e.name] as EventDefinition<string, z.ZodType>).create(e.payload, {
          id: this.ids.next(),
          occurredAt: meta.now,
          organizationId,
          actorId: meta.actorId,
          correlationId: meta.correlationId,
        }),
      ),
    );
  }
}
