import { ok, type AsyncResult, type OrganizationId, type Page, type UserId } from '@pravah/kernel';
import { z } from 'zod';
import { type Order, type StatusChange } from '../../domain/order';
import { type ReturnListQuery, type ReturnRepository, type WriteMeta } from '../../domain/ports';
import { type ReturnRequest } from '../../domain/return-request';
import { type OrderId, type ReturnRequestId } from '../../domain/types';
import { decodeKeyset, encodeKeyset } from '../cursor';
import { FUNCTIONS, call, type OrdersClientLike } from './client';
import { toOrder, toReturnRequest } from './mapping';
import { OrderRow, ReturnRow, pageRow } from './rows';

/** `ReturnRepository` over `orders_request_return` / `_decide_return` / `_complete_return` and the reads. */
export class SupabaseReturnRepository implements ReturnRepository {
  constructor(private readonly client: OrdersClientLike) {}

  async request(order: Order, request: ReturnRequest, meta: WriteMeta): AsyncResult<ReturnRequest> {
    const row = await call(
      this.client,
      FUNCTIONS.requestReturn,
      {
        p_order_id: order.id,
        p_return_id: request.id,
        p_reason: request.props.reason,
        p_lines: request.props.lines.map((l) => ({
          orderLineId: l.orderLineId,
          quantityScaled: l.quantity.scaled.toString(),
        })),
        p_correlation_id: meta.correlationId,
      },
      ReturnRow,
    );
    return row.ok ? ok(toReturnRequest(row.value)) : row;
  }

  async findById(
    organizationId: OrganizationId,
    id: ReturnRequestId,
  ): AsyncResult<ReturnRequest | null> {
    const row = await call(
      this.client,
      FUNCTIONS.getReturn,
      { p_return_id: id },
      ReturnRow.nullable(),
    );
    if (!row.ok) return row;
    return ok(row.value?.organizationId === organizationId ? toReturnRequest(row.value) : null);
  }

  async listForOrder(
    organizationId: OrganizationId,
    orderId: OrderId,
  ): AsyncResult<ReturnRequest[]> {
    const page = await this.page(organizationId, orderId, null, 100, undefined);
    return page.ok ? ok([...page.value.items]) : page;
  }

  async listForUser(_userId: UserId, orderId: OrderId): AsyncResult<ReturnRequest[]> {
    // RLS limits a customer to returns of their own orders.
    const page = await this.page(null, orderId, null, 100, undefined);
    return page.ok ? ok([...page.value.items]) : page;
  }

  list(query: ReturnListQuery): AsyncResult<Page<ReturnRequest>> {
    return this.page(
      query.organizationId,
      null,
      query.statuses,
      query.page.limit,
      query.page.cursor,
    );
  }

  async decide(request: ReturnRequest, meta: WriteMeta): AsyncResult<ReturnRequest> {
    const row = await call(
      this.client,
      FUNCTIONS.decideReturn,
      {
        p_return_id: request.id,
        p_decision: request.props.status,
        p_note: request.props.decisionNote,
        p_expected_version: request.props.version,
        p_correlation_id: meta.correlationId,
      },
      ReturnRow,
    );
    return row.ok ? ok(toReturnRequest(row.value)) : row;
  }

  async complete(
    _order: Order,
    request: ReturnRequest,
    change: StatusChange,
    stockReturnedByCreditNote: boolean,
    meta: WriteMeta,
  ): AsyncResult<{ readonly order: Order; readonly request: ReturnRequest }> {
    const result = await call(
      this.client,
      FUNCTIONS.completeReturn,
      {
        p_return_id: request.id,
        p_refund_route: request.props.refundRoute,
        p_credit_note_id: request.props.creditNoteId,
        p_refund_id: request.props.refundId,
        p_stock_returned_by_credit_note: stockReturnedByCreditNote,
        p_note: change.note,
        p_expected_version: request.props.version,
        p_correlation_id: meta.correlationId,
      },
      z.object({ order: OrderRow, request: ReturnRow }),
    );
    if (!result.ok) return result;
    return ok({
      order: toOrder(result.value.order),
      request: toReturnRequest(result.value.request),
    });
  }

  private async page(
    organizationId: OrganizationId | null,
    orderId: OrderId | null,
    statuses: readonly string[] | null,
    limit: number,
    cursor: string | undefined,
  ): AsyncResult<Page<ReturnRequest>> {
    const page = await call(
      this.client,
      FUNCTIONS.listReturns,
      {
        p_org: organizationId,
        p_order_id: orderId,
        p_statuses: statuses,
        p_limit: limit,
        p_cursor: decodeKeyset(cursor),
      },
      pageRow(ReturnRow),
    );
    if (!page.ok) return page;
    const next = page.value.nextCursor;
    return ok({
      items: page.value.items.map(toReturnRequest),
      nextCursor: next === null ? null : encodeKeyset(new Date(next.at), next.id),
    });
  }
}
