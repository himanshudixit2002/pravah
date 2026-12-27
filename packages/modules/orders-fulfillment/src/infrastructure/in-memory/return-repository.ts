import {
  CommonErrors,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type OrganizationId,
  type Page,
  type UserId,
} from '@pravah/kernel';
import { OrderErrors } from '../../domain/errors';
import { Order, type OrderProps, type StatusChange } from '../../domain/order';
import { historyForChange } from '../../domain/order-history';
import { type ReturnListQuery, type ReturnRepository, type WriteMeta } from '../../domain/ports';
import { ReturnRequest, type ReturnRequestProps } from '../../domain/return-request';
import { historyDraft } from '../../domain/timeline';
import { type OrderId, type ReturnRequestId } from '../../domain/types';
import { decodeKeyset, encodeKeyset, isAfter, newestFirst } from '../cursor';
import { storeHistory } from './history';
import { publishPending } from './publish';
import { type InMemoryContext, type InMemoryOrdersStore } from './store';

const isOpen = (r: ReturnRequestProps) => r.status === 'requested' || r.status === 'approved';

/** `ReturnRepository` over the shared store (`orders_request_return` / `_decide_return` / `_complete_return`). */
export class InMemoryReturnRepository implements ReturnRepository {
  constructor(
    private readonly store: InMemoryOrdersStore,
    private readonly context: InMemoryContext,
  ) {}

  async request(order: Order, request: ReturnRequest, meta: WriteMeta): AsyncResult<ReturnRequest> {
    const open = [...this.store.returns.values()].some((r) => r.orderId === order.id && isOpen(r));
    if (open) return err(OrderErrors.ReturnAlreadyOpen());
    const current = this.store.orders.get(order.id);
    if (current === undefined) return err(OrderErrors.OrderNotFound({ orderId: order.id }));
    const returnable = Order.rehydrate(current).checkReturnable(meta.now);
    if (!returnable.ok) return returnable;
    this.store.returns.set(request.id, request.props);
    storeHistory(
      this.store,
      this.context,
      current,
      historyDraft('return', meta.actor, meta.now, {
        note: request.props.reason,
        meta: {
          returnId: request.id,
          status: 'requested',
          refund: request.props.refundAmount.amount.toString(),
        },
      }),
    );
    await publishPending(this.context, current.organizationId, meta, request.pullEvents());
    return ok(ReturnRequest.rehydrate(request.props));
  }

  findById(organizationId: OrganizationId, id: ReturnRequestId): AsyncResult<ReturnRequest | null> {
    const props = this.store.returns.get(id);
    return Promise.resolve(
      ok(props?.organizationId === organizationId ? ReturnRequest.rehydrate(props) : null),
    );
  }

  listForOrder(organizationId: OrganizationId, orderId: OrderId): AsyncResult<ReturnRequest[]> {
    return Promise.resolve(
      ok(this.sorted((r) => r.organizationId === organizationId && r.orderId === orderId)),
    );
  }

  listForUser(userId: UserId, orderId: OrderId): AsyncResult<ReturnRequest[]> {
    const order = this.store.orders.get(orderId);
    if (order?.userId !== userId) return Promise.resolve(ok([]));
    return Promise.resolve(ok(this.sorted((r) => r.orderId === orderId)));
  }

  list(query: ReturnListQuery): AsyncResult<Page<ReturnRequest>> {
    const after = decodeKeyset(query.page.cursor);
    const rows = newestFirst(
      [...this.store.returns.values()].filter(
        (r) =>
          r.organizationId === query.organizationId &&
          (query.statuses === null || query.statuses.includes(r.status)),
      ),
      (r) => ({ at: r.requestedAt, id: r.id }),
    ).filter((r) => isAfter(r.requestedAt, r.id, after));
    const result = pageFromRows(rows.slice(0, query.page.limit + 1), query.page.limit, (r) =>
      encodeKeyset(r.requestedAt, r.id),
    );
    return Promise.resolve(
      ok({
        items: result.items.map((p) => ReturnRequest.rehydrate(p)),
        nextCursor: result.nextCursor,
      }),
    );
  }

  async decide(request: ReturnRequest, meta: WriteMeta): AsyncResult<ReturnRequest> {
    const stored = this.store.returns.get(request.id);
    if (stored === undefined) return err(OrderErrors.ReturnNotFound({ returnId: request.id }));
    if (stored.version !== request.props.version || stored.status !== 'requested') {
      return err(CommonErrors.Conflict({ record: 'order_return', status: stored.status }));
    }
    const saved: ReturnRequestProps = { ...request.props, version: stored.version + 1 };
    this.store.returns.set(saved.id, saved);
    const order = this.store.orders.get(saved.orderId);
    if (order !== undefined) {
      storeHistory(
        this.store,
        this.context,
        order,
        historyDraft('return', meta.actor, meta.now, {
          note: saved.decisionNote,
          meta: { returnId: saved.id, status: saved.status },
        }),
      );
    }
    await publishPending(this.context, saved.organizationId, meta, request.pullEvents());
    return ok(ReturnRequest.rehydrate(saved));
  }

  async complete(
    order: Order,
    request: ReturnRequest,
    change: StatusChange,
    stockReturnedByCreditNote: boolean,
    meta: WriteMeta,
  ): AsyncResult<{ readonly order: Order; readonly request: ReturnRequest }> {
    const stored = this.store.returns.get(request.id);
    const current = this.store.orders.get(order.id);
    if (stored === undefined) return err(OrderErrors.ReturnNotFound({ returnId: request.id }));
    if (current === undefined) return err(OrderErrors.OrderNotFound({ orderId: order.id }));
    if (
      stored.status !== 'approved' ||
      stored.version !== request.props.version ||
      current.version !== order.props.version
    ) {
      return err(CommonErrors.Conflict({ record: 'order_return', status: stored.status }));
    }
    if (
      !stockReturnedByCreditNote &&
      current.stockIssuedBy === 'order' &&
      this.context.stock !== null
    ) {
      const lines = request.props.lines.flatMap((l) => {
        const line = current.lines.find((x) => x.id === l.orderLineId);
        return line === undefined
          ? []
          : [
              {
                productId: line.snapshot.productId,
                variantId: line.snapshot.variantId,
                quantity: l.quantity,
              },
            ];
      });
      const back = await this.context.stock.returnStock(
        current.organizationId,
        request.id,
        current.id,
        lines,
      );
      if (!back.ok) return back;
    }
    const savedOrder: OrderProps = {
      ...order.props,
      version: current.version + 1,
      updatedAt: meta.now,
    };
    const savedReturn: ReturnRequestProps = { ...request.props, version: stored.version + 1 };
    this.store.orders.set(savedOrder.id, savedOrder);
    this.store.returns.set(savedReturn.id, savedReturn);
    storeHistory(
      this.store,
      this.context,
      savedOrder,
      historyDraft('return', meta.actor, meta.now, {
        meta: {
          returnId: savedReturn.id,
          status: 'completed',
          refundRoute: savedReturn.refundRoute,
          creditNoteId: savedReturn.creditNoteId,
        },
      }),
    );
    storeHistory(this.store, this.context, savedOrder, historyForChange(change));
    await publishPending(this.context, savedOrder.organizationId, meta, [
      ...order.pullEvents(),
      ...request.pullEvents(),
    ]);
    return ok({
      order: Order.rehydrate(savedOrder),
      request: ReturnRequest.rehydrate(savedReturn),
    });
  }

  private sorted(predicate: (r: ReturnRequestProps) => boolean): ReturnRequest[] {
    return newestFirst([...this.store.returns.values()].filter(predicate), (r) => ({
      at: r.requestedAt,
      id: r.id,
    })).map((p) => ReturnRequest.rehydrate(p));
  }
}
