import { EventCatalog, type EventDefinition, type EventPublisher } from '@pravah/events';
import {
  CommonErrors,
  DEFAULT_TIMEZONE,
  decodeCursor,
  encodeCursor,
  err,
  ok,
  pageFromRows,
  type Clock,
  type DomainError,
  type IdGenerator,
  type Page,
  type Result,
} from '@pravah/kernel';
import { type z } from 'zod';
import { documentNumber } from '../../domain/amounts';
import { fiscalYearOf, localDateOf } from '../../domain/dates';
import { type DebitNoteProps } from '../../domain/debit-note';
import { type PendingEvent } from '../../domain/events';
import { type ExpenseProps } from '../../domain/expense';
import { type ExpenseCategoryProps } from '../../domain/expense-category';
import { type GoodsReceiptProps } from '../../domain/goods-receipt';
import { type VendorPaymentProps } from '../../domain/payment';
import { type InventoryGateway, type WriteMeta } from '../../domain/ports';
import { type PurchaseOrderProps } from '../../domain/purchase-order';
import { type RecurringExpenseProps } from '../../domain/recurring-expense';
import { type DocumentSeries } from '../../domain/types';
import { type VendorBillProps } from '../../domain/vendor-bill';
import { type VendorProps } from '../../domain/vendor';

export interface InMemoryPurchasingOptions {
  /** The organizations' calendar (numbering fiscal years, recurring dates). Default Asia/Kolkata. */
  readonly timeZone?: string;
  readonly fiscalYearStartMonth?: number;
}

/**
 * The state of the in-memory adapters: one map per table, the document counters, idempotency keys
 * and the event bus. Every repository method is a unit of work that applies the same rules as the
 * matching SQL function and publishes its events in the same call (ADR-0051).
 */
export class InMemoryPurchasingDatabase {
  readonly vendors = new Map<string, VendorProps>();
  readonly purchaseOrders = new Map<string, PurchaseOrderProps>();
  readonly receipts = new Map<string, GoodsReceiptProps>();
  readonly bills = new Map<string, VendorBillProps>();
  readonly payments = new Map<string, VendorPaymentProps>();
  readonly debitNotes = new Map<string, DebitNoteProps>();
  readonly expenses = new Map<string, ExpenseProps>();
  readonly categories = new Map<string, ExpenseCategoryProps>();
  readonly recurring = new Map<string, RecurringExpenseProps>();
  private readonly idempotency = new Map<string, unknown>();
  private readonly sequences = new Map<string, number>();
  readonly timeZone: string;
  readonly fiscalYearStartMonth: number;

  constructor(
    readonly ids: IdGenerator,
    readonly clock: Clock,
    readonly publisher: EventPublisher,
    readonly inventory: InventoryGateway,
    options: InMemoryPurchasingOptions = {},
  ) {
    this.timeZone = options.timeZone ?? DEFAULT_TIMEZONE;
    this.fiscalYearStartMonth = options.fiscalYearStartMonth ?? 4;
  }

  /** Gapless per organization, series and fiscal year (foundation `app.next_document_number`). */
  nextNumber(organizationId: string, series: DocumentSeries, at: Date): string {
    const fiscalYear = fiscalYearOf(localDateOf(at, this.timeZone), this.fiscalYearStartMonth);
    const key = `${organizationId}|${series}|${fiscalYear}`;
    const next = (this.sequences.get(key) ?? 0) + 1;
    this.sequences.set(key, next);
    return documentNumber(series, fiscalYear, next);
  }

  /** The stored result of an earlier call with the same key, if any. */
  recall<T>(organizationId: string, scope: string, meta: WriteMeta): T | undefined {
    if (meta.idempotencyKey === null) return undefined;
    return this.idempotency.get(`${organizationId}|${scope}|${meta.idempotencyKey}`) as
      T | undefined;
  }

  remember<T>(organizationId: string, scope: string, meta: WriteMeta, result: T): T {
    if (meta.idempotencyKey !== null)
      this.idempotency.set(`${organizationId}|${scope}|${meta.idempotencyKey}`, result);
    return result;
  }

  async publish(
    organizationId: string,
    events: readonly PendingEvent[],
    meta: WriteMeta,
  ): Promise<void> {
    if (events.length === 0) return;
    const envelopes = events.map((event) =>
      (EventCatalog[event.name] as EventDefinition<string, z.ZodType>).create(event.payload, {
        id: this.ids.next(),
        occurredAt: meta.at,
        organizationId,
        actorId: meta.actorId,
        correlationId: meta.correlationId,
      }),
    );
    await this.publisher.publish(envelopes);
  }
}

/** Optimistic concurrency: the caller's copy must carry the stored version. */
export function sameVersion(
  stored: { readonly version: number } | undefined,
  candidate: { readonly version: number },
  record: string,
): Result<void, DomainError> {
  if (stored === undefined) return err(CommonErrors.NotFound({ record }));
  return stored.version === candidate.version
    ? ok()
    : err(CommonErrors.Conflict({ record, actual: stored.version, expected: candidate.version }));
}

export type SortKey = readonly [string, string];

/**
 * Keyset page over rows sorted by `(key, id)`: the cursor is the last row's key, strictly after
 * which the next page starts (descending or ascending), the same contract as the SQL reads.
 */
export function keysetPage<T>(
  rows: readonly T[],
  keyOf: (row: T) => SortKey,
  order: 'asc' | 'desc',
  limit: number,
  cursor: string | null,
): Page<T> {
  const sign = order === 'asc' ? 1 : -1;
  const compare = (a: SortKey, b: SortKey): number =>
    sign * (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
  const sorted = [...rows].sort((a, b) => compare(keyOf(a), keyOf(b)));
  const after = cursor === null ? null : decodeCursor<SortKey>(cursor);
  const remaining =
    after === null ? sorted : sorted.filter((row) => compare(keyOf(row), after) > 0);
  return pageFromRows(remaining.slice(0, limit + 1), limit, (row) => encodeCursor(keyOf(row)));
}
