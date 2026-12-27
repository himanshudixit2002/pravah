import {
  CommonErrors,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type CustomerId,
  type Money,
  type OrganizationId,
  type Page,
  type UserId,
} from '@pravah/kernel';
import { judgeOtp } from '../../domain/delivery-otp';
import { OrderErrors } from '../../domain/errors';
import { type DeliveryOtpState, type ProofOfDelivery } from '../../domain/fulfilment';
import {
  Order,
  type CapturedPayment,
  type OrderProps,
  type StatusChange,
} from '../../domain/order';
import { type OrderDraft } from '../../domain/order-draft';
import { historyForChange } from '../../domain/order-history';
import {
  type CustomerOrderRow,
  type MyOrderListQuery,
  type OrderListQuery,
  type OrderRepository,
  type OtpOutcome,
  type PlaceResult,
  type WriteMeta,
} from '../../domain/ports';
import { stockEffectOf } from '../../domain/stock-effects';
import {
  customerTimeline,
  historyDraft,
  sortTimeline,
  type HistoryDraft,
  type HistoryEntry,
} from '../../domain/timeline';
import { type InvoiceId, type OrderId, type RefundId } from '../../domain/types';
import { decodeKeyset, encodeKeyset, isAfter, newestFirst } from '../cursor';
import { storeHistory } from './history';
import { placeOrder } from './place';
import { publishPending } from './publish';
import { type InMemoryContext, type InMemoryOrdersStore } from './store';

const stockLines = (props: OrderProps) =>
  props.lines.map((l) => ({
    productId: l.snapshot.productId,
    variantId: l.snapshot.variantId,
    quantity: l.quantity,
  }));

function matches(order: OrderProps, query: OrderListQuery): boolean {
  if (order.organizationId !== query.organizationId) return false;
  if (query.statuses !== null && !query.statuses.includes(order.status)) return false;
  if (query.paymentStatuses !== null && !query.paymentStatuses.includes(order.paymentStatus))
    return false;
  if (query.method !== null && order.fulfilment.method !== query.method) return false;
  if (
    query.branchIds !== null &&
    order.branchId !== null &&
    !query.branchIds.includes(order.branchId)
  )
    return false;
  if (query.customerId !== null && order.customerId !== query.customerId) return false;
  const placed = order.timestamps.placedAt.getTime();
  if (query.placedFrom !== null && placed < query.placedFrom.getTime()) return false;
  if (query.placedTo !== null && placed > query.placedTo.getTime()) return false;
  return query.search === null || order.number.toLowerCase().includes(query.search.toLowerCase());
}

function page<T>(
  rows: readonly T[],
  key: (row: T) => OrderProps,
  limit: number,
  cursor: string | undefined,
): Page<T> {
  const after = decodeKeyset(cursor);
  const sorted = newestFirst(rows, (r) => ({ at: key(r).timestamps.placedAt, id: key(r).id }));
  const visible = sorted.filter((r) => isAfter(key(r).timestamps.placedAt, key(r).id, after));
  return pageFromRows(visible.slice(0, limit + 1), limit, (r) =>
    encodeKeyset(key(r).timestamps.placedAt, key(r).id),
  );
}

/**
 * `OrderRepository` over the shared store, reproducing the SQL functions: version checks, history
 * rows, the stock effect of each transition (`StockReservations`), OTP hashes, numbering. Events the
 * aggregate collected are published with the write.
 */
export class InMemoryOrderRepository implements OrderRepository {
  constructor(
    private readonly store: InMemoryOrdersStore,
    private readonly context: InMemoryContext,
  ) {}

  place(draft: OrderDraft, meta: WriteMeta): AsyncResult<PlaceResult> {
    return placeOrder(this.store, this.context, draft, meta);
  }

  findById(organizationId: OrganizationId, id: OrderId): AsyncResult<Order | null> {
    const props = this.store.orders.get(id);
    return Promise.resolve(
      ok(props?.organizationId === organizationId ? Order.rehydrate(props) : null),
    );
  }

  findForUser(userId: UserId, id: OrderId): AsyncResult<Order | null> {
    const props = this.store.orders.get(id);
    return Promise.resolve(ok(props?.userId === userId ? Order.rehydrate(props) : null));
  }

  list(query: OrderListQuery): AsyncResult<Page<Order>> {
    const rows = [...this.store.orders.values()].filter((o) => matches(o, query));
    const result = page(rows, (r) => r, query.page.limit, query.page.cursor);
    return Promise.resolve(
      ok({ items: result.items.map((p) => Order.rehydrate(p)), nextCursor: result.nextCursor }),
    );
  }

  listForUser(query: MyOrderListQuery): AsyncResult<Page<CustomerOrderRow>> {
    const rows = [...this.store.orders.values()].filter(
      (o) =>
        o.userId === query.userId &&
        (query.organizationId === null || o.organizationId === query.organizationId) &&
        (query.statuses === null || query.statuses.includes(o.status)),
    );
    const result = page(rows, (r) => r, query.page.limit, query.page.cursor);
    return Promise.resolve(
      ok({
        items: result.items.map((p) => {
          const org = this.store.organizations.get(p.organizationId);
          return {
            order: Order.rehydrate(p),
            businessName: org?.name ?? '',
            businessSlug: org?.slug ?? '',
          };
        }),
        nextCursor: result.nextCursor,
      }),
    );
  }

  history(organizationId: OrganizationId, orderId: OrderId): AsyncResult<HistoryEntry[]> {
    const order = this.store.orders.get(orderId);
    if (order?.organizationId !== organizationId) return Promise.resolve(ok([]));
    return Promise.resolve(ok(sortTimeline(this.store.historyOf(orderId))));
  }

  customerHistory(userId: UserId, orderId: OrderId): AsyncResult<HistoryEntry[]> {
    const order = this.store.orders.get(orderId);
    if (order?.userId !== userId) return Promise.resolve(ok([]));
    return Promise.resolve(ok(sortTimeline(customerTimeline(this.store.historyOf(orderId)))));
  }

  async saveTransition(
    order: Order,
    change: StatusChange,
    expectedVersion: number,
    meta: WriteMeta,
  ): AsyncResult<Order> {
    const current = this.current(order.id, expectedVersion);
    if (!current.ok) return current;
    const org = this.store.organizations.get(current.value.organizationId);
    if (change.assigneeUserId !== null && org?.memberIds.has(change.assigneeUserId) !== true) {
      return err(OrderErrors.AssigneeNotMember({ assigneeUserId: change.assigneeUserId }));
    }
    let stockIssuedBy = order.props.stockIssuedBy;
    // The customer cannot move stock (inventory checks order.manage); inventory's own
    // OrderStatusChanged handler releases a customer-cancelled reservation.
    const effect =
      meta.actor.kind === 'customer' ? null : stockEffectOf(change, current.value.stockIssuedBy);
    const stock = this.context.stock;
    if (effect !== null && stock !== null) {
      const p = current.value;
      const done =
        effect === 'reserve'
          ? await stock.reserve(p.organizationId, p.id, p.branchId, stockLines(p))
          : effect === 'release'
            ? await stock.release(p.organizationId, p.id)
            : await stock.issue(p.organizationId, p.id, p.branchId);
      if (!done.ok) return done;
    }
    if (effect === 'issue') stockIssuedBy = 'order';
    const saved = this.save({ ...order.props, stockIssuedBy }, expectedVersion, meta.now);
    storeHistory(this.store, this.context, saved, historyForChange(change));
    if (change.payment !== null) {
      storeHistory(
        this.store,
        this.context,
        saved,
        historyDraft('payment', meta.actor, meta.now, {
          note: 'Payment received',
          meta: {
            paymentId: change.payment.paymentId,
            amount: change.payment.amount.amount.toString(),
          },
        }),
      );
    }
    await publishPending(this.context, saved.organizationId, meta, order.pullEvents());
    return ok(Order.rehydrate(saved));
  }

  async saveProof(
    order: Order,
    proof: ProofOfDelivery,
    expectedVersion: number,
    meta: WriteMeta,
  ): AsyncResult<Order> {
    const current = this.current(order.id, expectedVersion);
    if (!current.ok) return current;
    if (current.value.fulfilment.proof !== null) return err(OrderErrors.ProofAlreadyCaptured());
    const saved = this.save(order.props, expectedVersion, meta.now);
    storeHistory(
      this.store,
      this.context,
      saved,
      historyDraft('proof', meta.actor, meta.now, {
        note: 'Delivery photo captured',
        meta: { method: proof.type },
      }),
    );
    await publishPending(this.context, saved.organizationId, meta, order.pullEvents());
    return ok(Order.rehydrate(saved));
  }

  async verifyOtp(order: Order, candidateHash: string, meta: WriteMeta): AsyncResult<OtpOutcome> {
    const current = this.store.orders.get(order.id);
    const stored = this.store.otps.get(order.id);
    if (current === undefined) return err(OrderErrors.OrderNotFound({ orderId: order.id }));
    if (stored === undefined || current.fulfilment.otp === null)
      return err(OrderErrors.OtpNotIssued());
    const fresh = Order.rehydrate(current);
    const window = fresh.checkProofWindow();
    if (!window.ok) return window;
    const verdict = judgeOtp(stored, candidateHash, meta.now);
    if (verdict !== 'verified') {
      const attempts = verdict === 'invalid' ? stored.attempts + 1 : stored.attempts;
      const state: DeliveryOtpState = { ...current.fulfilment.otp, attempts };
      this.store.otps.set(order.id, { ...stored, attempts });
      this.store.orders.set(order.id, {
        ...current,
        fulfilment: { ...current.fulfilment, otp: state },
      });
      return ok({
        verdict,
        attemptsLeft: Math.max(stored.maxAttempts - attempts, 0),
        order: Order.rehydrate(this.store.orders.get(order.id) ?? current),
      });
    }
    const captured = fresh.captureProof({
      type: 'otp',
      fileId: null,
      capturedAt: meta.now,
      capturedBy: meta.actor.userId,
    });
    if (!captured.ok) return captured;
    const saved = this.save(fresh.props, current.version, meta.now);
    storeHistory(
      this.store,
      this.context,
      saved,
      historyDraft('proof', meta.actor, meta.now, {
        note: 'Delivery OTP verified',
        meta: { method: 'otp' },
      }),
    );
    await publishPending(this.context, saved.organizationId, meta, fresh.pullEvents());
    return ok({
      verdict,
      attemptsLeft: Math.max(stored.maxAttempts - stored.attempts, 0),
      order: Order.rehydrate(saved),
    });
  }

  issueOtp(
    order: Order,
    otp: { readonly hash: string; readonly state: DeliveryOtpState },
    meta: WriteMeta,
  ): AsyncResult<Order> {
    const current = this.store.orders.get(order.id);
    if (current === undefined)
      return Promise.resolve(err(OrderErrors.OrderNotFound({ orderId: order.id })));
    const allowed = Order.rehydrate(current).checkProofWindow();
    if (!allowed.ok) return Promise.resolve(allowed);
    this.store.otps.set(order.id, { hash: otp.hash, ...otp.state });
    const next = { ...current, fulfilment: { ...current.fulfilment, otp: otp.state } };
    this.store.orders.set(order.id, next);
    storeHistory(
      this.store,
      this.context,
      next,
      historyDraft('proof', meta.actor, meta.now, {
        note: 'Delivery OTP sent',
        meta: { expiresAt: otp.state.expiresAt.toISOString() },
      }),
    );
    return Promise.resolve(ok(Order.rehydrate(next)));
  }

  addHistory(order: Order, entry: HistoryDraft, _meta: WriteMeta): AsyncResult<HistoryEntry> {
    if (!this.store.orders.has(order.id))
      return Promise.resolve(err(OrderErrors.OrderNotFound({ orderId: order.id })));
    return Promise.resolve(ok(storeHistory(this.store, this.context, order.props, entry)));
  }

  recordPayment(order: Order, payment: CapturedPayment, meta: WriteMeta): AsyncResult<Order> {
    const current = this.store.orders.get(order.id);
    if (current === undefined)
      return Promise.resolve(err(OrderErrors.OrderNotFound({ orderId: order.id })));
    if (current.paymentId === payment.paymentId)
      return Promise.resolve(ok(Order.rehydrate(current)));
    if (current.paymentStatus !== 'unpaid') return Promise.resolve(err(OrderErrors.AlreadyPaid()));
    const saved = this.save(
      { ...current, paymentStatus: 'paid', paymentId: payment.paymentId },
      current.version,
      meta.now,
    );
    storeHistory(
      this.store,
      this.context,
      saved,
      historyDraft('payment', meta.actor, meta.now, {
        note: 'Payment received',
        meta: { paymentId: payment.paymentId, amount: payment.amount.amount.toString() },
      }),
    );
    return Promise.resolve(ok(Order.rehydrate(saved)));
  }

  recordRefund(
    order: Order,
    refund: { readonly refundId: RefundId; readonly amount: Money },
    meta: WriteMeta,
  ): AsyncResult<'recorded' | 'duplicate'> {
    const key = `${order.id}:${refund.refundId}`;
    if (this.store.refunds.has(key)) return Promise.resolve(ok('duplicate'));
    const current = this.store.orders.get(order.id);
    if (current === undefined)
      return Promise.resolve(err(OrderErrors.OrderNotFound({ orderId: order.id })));
    const counted = Order.rehydrate(current);
    const added = counted.recordRefund(refund.amount);
    if (!added.ok) return Promise.resolve(added);
    this.store.refunds.add(key);
    const saved = this.save(counted.props, current.version, meta.now);
    storeHistory(
      this.store,
      this.context,
      saved,
      historyDraft('refund', meta.actor, meta.now, {
        note: 'Refund completed',
        meta: {
          refundId: refund.refundId,
          amount: refund.amount.amount.toString(),
          stage: 'completed',
        },
      }),
    );
    return Promise.resolve(ok('recorded'));
  }

  async linkInvoice(
    order: Order,
    invoiceId: InvoiceId,
    issuedStock: boolean,
    meta: WriteMeta,
  ): AsyncResult<Order> {
    const current = this.store.orders.get(order.id);
    if (current === undefined) return err(OrderErrors.OrderNotFound({ orderId: order.id }));
    if (current.invoiceId === invoiceId) return ok(Order.rehydrate(current));
    if (current.invoiceId !== null)
      return err(OrderErrors.InvoiceMismatch({ invoiceId: current.invoiceId }));
    const takesStock = issuedStock && current.stockIssuedBy === null;
    if (takesStock && this.context.stock !== null) {
      const released = await this.context.stock.release(current.organizationId, current.id);
      if (!released.ok) return released;
    }
    const saved = this.save(
      { ...current, invoiceId, stockIssuedBy: takesStock ? 'invoice' : current.stockIssuedBy },
      current.version,
      meta.now,
    );
    storeHistory(
      this.store,
      this.context,
      saved,
      historyDraft('invoice', meta.actor, meta.now, {
        note: 'Invoice raised',
        meta: { invoiceId },
      }),
    );
    return ok(Order.rehydrate(saved));
  }

  mergeCustomers(
    organizationId: OrganizationId,
    survivorId: CustomerId,
    loserIds: readonly CustomerId[],
  ): AsyncResult<number> {
    let moved = 0;
    for (const [id, props] of this.store.orders) {
      if (props.organizationId === organizationId && loserIds.includes(props.customerId)) {
        this.store.orders.set(id, { ...props, customerId: survivorId });
        moved += 1;
      }
    }
    for (const [key, customerId] of this.store.customers) {
      if (key.startsWith(`${organizationId}:`) && loserIds.includes(customerId))
        this.store.customers.set(key, survivorId);
    }
    return Promise.resolve(ok(moved));
  }

  slotUsage(
    organizationId: OrganizationId,
    fromDate: string,
    toDate: string,
  ): AsyncResult<ReadonlyMap<string, number>> {
    const usage = new Map<string, number>();
    for (const props of this.store.orders.values()) {
      const slot = props.deliverySlot;
      if (props.organizationId !== organizationId || props.status === 'cancelled' || slot === null)
        continue;
      if (slot.date < fromDate || slot.date > toDate) continue;
      const key = `${slot.date} ${slot.start}`;
      usage.set(key, (usage.get(key) ?? 0) + 1);
    }
    return Promise.resolve(ok(usage));
  }

  listStaleUnpaid(placedBefore: Date, limit: number): AsyncResult<Order[]> {
    const rows = [...this.store.orders.values()]
      .filter(
        (o) =>
          o.status === 'placed' &&
          o.paymentMode === 'pay_online' &&
          o.paymentStatus === 'unpaid' &&
          o.timestamps.placedAt.getTime() < placedBefore.getTime(),
      )
      .sort((a, b) => a.timestamps.placedAt.getTime() - b.timestamps.placedAt.getTime())
      .slice(0, limit);
    return Promise.resolve(ok(rows.map((p) => Order.rehydrate(p))));
  }

  private current(id: OrderId, expectedVersion: number) {
    const current = this.store.orders.get(id);
    if (current === undefined) return err(OrderErrors.OrderNotFound({ orderId: id }));
    if (current.version !== expectedVersion) {
      return err(
        CommonErrors.Conflict({
          record: 'order',
          expected: expectedVersion,
          actual: current.version,
        }),
      );
    }
    return ok(current);
  }

  private save(props: OrderProps, expectedVersion: number, at: Date): OrderProps {
    const saved: OrderProps = { ...props, version: expectedVersion + 1, updatedAt: at };
    this.store.orders.set(saved.id, saved);
    return saved;
  }
}
