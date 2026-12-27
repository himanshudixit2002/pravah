import {
  ok,
  type AsyncResult,
  type CustomerId,
  type Money,
  type OrganizationId,
  type Page,
  type UserId,
} from '@pravah/kernel';
import { z } from 'zod';
import { type DeliveryOtpState, type ProofOfDelivery } from '../../domain/fulfilment';
import { type CapturedPayment, type Order, type StatusChange } from '../../domain/order';
import { type OrderDraft } from '../../domain/order-draft';
import {
  type CustomerOrderRow,
  type MyOrderListQuery,
  type OrderListQuery,
  type OrderRepository,
  type OtpOutcome,
  type PlaceResult,
  type WriteMeta,
} from '../../domain/ports';
import { type HistoryDraft, type HistoryEntry } from '../../domain/timeline';
import { type InvoiceId, type OrderId, type RefundId } from '../../domain/types';
import { decodeKeyset, encodeKeyset } from '../cursor';
import { FUNCTIONS, call, type OrdersClientLike } from './client';
import { toHistoryEntry, toOrder } from './mapping';
import { HistoryRow, OrderRow, pageRow } from './rows';

const ProofOutcome = z.object({
  verdict: z.enum(['verified', 'invalid', 'expired', 'locked']),
  attemptsLeft: z.number().int(),
  order: OrderRow,
});

const MineRow = z.object({ order: OrderRow, businessName: z.string(), businessSlug: z.string() });

/** The draft as `orders_place` takes it; SQL re-prices it from the catalog and re-checks everything. */
export function placePayload(draft: OrderDraft): Record<string, unknown> {
  return {
    organizationId: draft.organizationId,
    branchId: draft.branchId,
    fulfilment: draft.method === 'pickup' ? 'pickup' : 'delivery',
    paymentMode: draft.paymentMode,
    lines: draft.lines.map((l) => ({
      variantId: l.snapshot.variantId,
      quantityScaled: l.quantity.scaled.toString(),
      expectedUnitPriceMinor: l.unitPrice.amount.toString(),
    })),
    deliveryAddress: draft.deliveryAddress,
    deliverySlot: draft.deliverySlot,
    notes: draft.notes,
    customerName: draft.customerName,
    idempotencyKey: draft.idempotencyKey,
  };
}

/** What `orders_transition` reads from `p_meta` for a status change. */
export function transitionMeta(change: StatusChange): Record<string, unknown> {
  return {
    ...(change.courier === null ? {} : { ...change.courier }),
    ...(change.assigneeUserId === null ? {} : { assigneeUserId: change.assigneeUserId }),
    ...(change.cancelReason === null ? {} : { cancelReason: change.cancelReason }),
    ...(change.paymentCollected ? { paymentCollected: true } : {}),
    ...(change.payment === null
      ? {}
      : {
          payment: {
            paymentId: change.payment.paymentId,
            amountMinor: change.payment.amount.amount.toString(),
            currency: change.payment.amount.currency.code,
          },
        }),
  };
}

function cursorArg(cursor: string | undefined): { at: string; id: string } | null {
  return decodeKeyset(cursor);
}

function nextCursor(cursor: { at: string; id: string } | null): string | null {
  return cursor === null ? null : encodeKeyset(new Date(cursor.at), cursor.id);
}

/**
 * `OrderRepository` over the orders SQL functions: each write is one function (one transaction)
 * that also appends its events, so nothing is published from here (ADR-0051). `serviceClient` makes
 * the one server-only write a member's session must not make: storing a delivery OTP (ADR-0077).
 */
export class SupabaseOrderRepository implements OrderRepository {
  constructor(
    private readonly client: OrdersClientLike,
    private readonly serviceClient: OrdersClientLike,
  ) {}

  async place(draft: OrderDraft, meta: WriteMeta): AsyncResult<PlaceResult> {
    const result = await call(
      this.client,
      FUNCTIONS.place,
      { p_payload: placePayload(draft), p_correlation_id: meta.correlationId },
      z.object({ order: OrderRow, replayed: z.boolean() }),
    );
    return result.ok
      ? ok({ order: toOrder(result.value.order), replayed: result.value.replayed })
      : result;
  }

  async findById(organizationId: OrganizationId, id: OrderId): AsyncResult<Order | null> {
    const row = await call(this.client, FUNCTIONS.get, { p_order_id: id }, OrderRow.nullable());
    if (!row.ok) return row;
    return ok(row.value?.organizationId === organizationId ? toOrder(row.value) : null);
  }

  async findForUser(userId: UserId, id: OrderId): AsyncResult<Order | null> {
    const row = await call(this.client, FUNCTIONS.get, { p_order_id: id }, OrderRow.nullable());
    if (!row.ok) return row;
    return ok(row.value?.userId === userId ? toOrder(row.value) : null);
  }

  async list(query: OrderListQuery): AsyncResult<Page<Order>> {
    const filter = {
      ...(query.statuses === null ? {} : { statuses: query.statuses }),
      ...(query.paymentStatuses === null ? {} : { paymentStatuses: query.paymentStatuses }),
      ...(query.method === null ? {} : { method: query.method }),
      ...(query.branchIds === null ? {} : { branchIds: query.branchIds }),
      ...(query.customerId === null ? {} : { customerId: query.customerId }),
      ...(query.placedFrom === null ? {} : { placedFrom: query.placedFrom.toISOString() }),
      ...(query.placedTo === null ? {} : { placedTo: query.placedTo.toISOString() }),
      ...(query.search === null ? {} : { search: query.search }),
    };
    const page = await call(
      this.client,
      FUNCTIONS.list,
      {
        p_org: query.organizationId,
        p_filter: filter,
        p_limit: query.page.limit,
        p_cursor: cursorArg(query.page.cursor),
      },
      pageRow(OrderRow),
    );
    if (!page.ok) return page;
    return ok({
      items: page.value.items.map(toOrder),
      nextCursor: nextCursor(page.value.nextCursor),
    });
  }

  async listForUser(query: MyOrderListQuery): AsyncResult<Page<CustomerOrderRow>> {
    const filter = {
      ...(query.organizationId === null ? {} : { organizationId: query.organizationId }),
      ...(query.statuses === null ? {} : { statuses: query.statuses }),
    };
    const page = await call(
      this.client,
      FUNCTIONS.listMine,
      { p_filter: filter, p_limit: query.page.limit, p_cursor: cursorArg(query.page.cursor) },
      pageRow(MineRow),
    );
    if (!page.ok) return page;
    return ok({
      items: page.value.items
        .filter((r) => r.order.userId === query.userId)
        .map((r) => ({
          order: toOrder(r.order),
          businessName: r.businessName,
          businessSlug: r.businessSlug,
        })),
      nextCursor: nextCursor(page.value.nextCursor),
    });
  }

  async history(organizationId: OrganizationId, orderId: OrderId): AsyncResult<HistoryEntry[]> {
    const rows = await call(
      this.client,
      FUNCTIONS.history,
      { p_order_id: orderId },
      z.array(HistoryRow),
    );
    if (!rows.ok) return rows;
    return ok(rows.value.filter((r) => r.organizationId === organizationId).map(toHistoryEntry));
  }

  async customerHistory(_userId: UserId, orderId: OrderId): AsyncResult<HistoryEntry[]> {
    // RLS already limits a customer to the entries meant for them; filter again in case a member asks.
    const rows = await call(
      this.client,
      FUNCTIONS.history,
      { p_order_id: orderId },
      z.array(HistoryRow),
    );
    if (!rows.ok) return rows;
    return ok(rows.value.filter((r) => r.visibility === 'customer').map(toHistoryEntry));
  }

  async saveTransition(
    order: Order,
    change: StatusChange,
    expectedVersion: number,
    meta: WriteMeta,
  ): AsyncResult<Order> {
    const row = await call(
      this.client,
      FUNCTIONS.transition,
      {
        p_order_id: order.id,
        p_to: change.to,
        p_note: change.note,
        p_meta: transitionMeta(change),
        p_expected_version: expectedVersion,
        p_correlation_id: meta.correlationId,
      },
      OrderRow,
    );
    return row.ok ? ok(toOrder(row.value)) : row;
  }

  async saveProof(
    order: Order,
    proof: ProofOfDelivery,
    expectedVersion: number,
    meta: WriteMeta,
  ): AsyncResult<Order> {
    const outcome = await call(
      this.client,
      FUNCTIONS.captureProof,
      {
        p_order_id: order.id,
        p_method: 'photo',
        p_file_id: proof.fileId,
        p_otp_hash: null,
        p_expected_version: expectedVersion,
        p_correlation_id: meta.correlationId,
      },
      ProofOutcome,
    );
    return outcome.ok ? ok(toOrder(outcome.value.order)) : outcome;
  }

  async verifyOtp(order: Order, candidateHash: string, meta: WriteMeta): AsyncResult<OtpOutcome> {
    const outcome = await call(
      this.client,
      FUNCTIONS.captureProof,
      {
        p_order_id: order.id,
        p_method: 'otp',
        p_file_id: null,
        p_otp_hash: candidateHash,
        p_expected_version: null,
        p_correlation_id: meta.correlationId,
      },
      ProofOutcome,
    );
    if (!outcome.ok) return outcome;
    return ok({
      verdict: outcome.value.verdict,
      attemptsLeft: outcome.value.attemptsLeft,
      order: toOrder(outcome.value.order),
    });
  }

  async issueOtp(
    order: Order,
    otp: { readonly hash: string; readonly state: DeliveryOtpState },
    meta: WriteMeta,
  ): AsyncResult<Order> {
    const row = await call(
      this.serviceClient,
      FUNCTIONS.issueOtp,
      {
        p_order_id: order.id,
        p_otp_hash: otp.hash,
        p_expires_at: otp.state.expiresAt.toISOString(),
        p_max_attempts: otp.state.maxAttempts,
        p_correlation_id: meta.correlationId,
      },
      OrderRow,
    );
    return row.ok ? ok(toOrder(row.value)) : row;
  }

  async addHistory(order: Order, entry: HistoryDraft, _meta: WriteMeta): AsyncResult<HistoryEntry> {
    const row = await call(
      this.client,
      FUNCTIONS.addNote,
      {
        p_order_id: order.id,
        p_kind: entry.kind,
        p_note: entry.note,
        p_visibility: entry.visibility,
        p_meta: entry.meta,
      },
      HistoryRow,
    );
    return row.ok ? ok(toHistoryEntry(row.value)) : row;
  }

  async recordPayment(
    order: Order,
    payment: CapturedPayment,
    _meta: WriteMeta,
  ): AsyncResult<Order> {
    const row = await call(
      this.client,
      FUNCTIONS.recordPayment,
      {
        p_order_id: order.id,
        p_payment_id: payment.paymentId,
        p_amount_minor: payment.amount.amount.toString(),
        p_currency: payment.amount.currency.code,
      },
      OrderRow,
    );
    return row.ok ? ok(toOrder(row.value)) : row;
  }

  async recordRefund(
    order: Order,
    refund: { readonly refundId: RefundId; readonly amount: Money },
    _meta: WriteMeta,
  ): AsyncResult<'recorded' | 'duplicate'> {
    const result = await call(
      this.client,
      FUNCTIONS.recordRefund,
      {
        p_order_id: order.id,
        p_refund_id: refund.refundId,
        p_amount_minor: refund.amount.amount.toString(),
        p_currency: refund.amount.currency.code,
      },
      z.object({ outcome: z.enum(['recorded', 'duplicate']) }),
    );
    return result.ok ? ok(result.value.outcome) : result;
  }

  async linkInvoice(
    order: Order,
    invoiceId: InvoiceId,
    issuedStock: boolean,
    meta: WriteMeta,
  ): AsyncResult<Order> {
    const row = await call(
      this.client,
      FUNCTIONS.linkInvoice,
      {
        p_order_id: order.id,
        p_invoice_id: invoiceId,
        p_issued_stock: issuedStock,
        p_correlation_id: meta.correlationId,
      },
      OrderRow,
    );
    return row.ok ? ok(toOrder(row.value)) : row;
  }

  mergeCustomers(
    organizationId: OrganizationId,
    survivorId: CustomerId,
    loserIds: readonly CustomerId[],
  ): AsyncResult<number> {
    return call(
      this.client,
      FUNCTIONS.mergeCustomers,
      { p_org: organizationId, p_survivor: survivorId, p_losers: loserIds },
      z.number().int(),
    );
  }

  async slotUsage(
    organizationId: OrganizationId,
    fromDate: string,
    toDate: string,
  ): AsyncResult<ReadonlyMap<string, number>> {
    const rows = await call(
      this.client,
      FUNCTIONS.slotUsage,
      { p_org: organizationId, p_from: fromDate, p_to: toDate },
      z.array(z.object({ date: z.string(), start: z.string(), count: z.number().int() })),
    );
    if (!rows.ok) return rows;
    return ok(new Map(rows.value.map((r) => [`${r.date} ${r.start}`, r.count])));
  }

  async listStaleUnpaid(placedBefore: Date, limit: number): AsyncResult<Order[]> {
    const rows = await call(
      this.client,
      FUNCTIONS.listStaleUnpaid,
      { p_before: placedBefore.toISOString(), p_limit: limit },
      z.array(OrderRow),
    );
    return rows.ok ? ok(rows.value.map(toOrder)) : rows;
  }
}
