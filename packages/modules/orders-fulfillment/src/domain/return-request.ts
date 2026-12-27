import {
  Money,
  Quantity,
  err,
  ok,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { OrderErrors } from './errors';
import { type Order } from './order';
import { EventCollector, pendingEvent, type PendingEvent } from './pending-event';
import { defineStateMachine } from './state-machine';
import {
  ORDER_LIMITS,
  type CreditNoteId,
  type OrderId,
  type OrderLineId,
  type RefundId,
  type RefundRoute,
  type ReturnRequestId,
  type ReturnStatus,
} from './types';

export type ReturnAction = 'approve' | 'reject' | 'complete';

/** requested → approved → completed, or requested → rejected. */
export const returnStatusMachine = defineStateMachine<ReturnStatus, ReturnAction>({
  requested: { approve: 'approved', reject: 'rejected' },
  approved: { complete: 'completed' },
  rejected: {},
  completed: {},
});

export interface ReturnLine {
  readonly orderLineId: OrderLineId;
  readonly quantity: Quantity;
  /** The share of the line total this quantity refunds. */
  readonly amount: Money;
}

export interface ReturnRequestProps {
  readonly id: ReturnRequestId;
  readonly organizationId: OrganizationId;
  readonly orderId: OrderId;
  readonly customerId: CustomerId;
  readonly status: ReturnStatus;
  readonly reason: string;
  readonly lines: readonly ReturnLine[];
  readonly refundAmount: Money;
  readonly refundRoute: RefundRoute | null;
  readonly creditNoteId: CreditNoteId | null;
  readonly refundId: RefundId | null;
  readonly decisionNote: string | null;
  readonly requestedBy: UserId;
  readonly decidedBy: UserId | null;
  readonly requestedAt: Date;
  readonly decidedAt: Date | null;
  readonly completedAt: Date | null;
  readonly version: number;
}

export interface ReturnLineRequest {
  readonly orderLineId: OrderLineId;
  readonly quantityScaled: bigint;
}

export interface NewReturnRequest {
  readonly id: ReturnRequestId;
  readonly lines: readonly ReturnLineRequest[];
  readonly reason: string;
  readonly requestedBy: UserId;
  readonly now: Date;
}

/** The refund for returning `scaled` of a line: its total pro rata, half up; all of it is exact. */
export function refundShare(lineTotal: Money, lineScaled: bigint, scaled: bigint): Money {
  return scaled === lineScaled ? lineTotal : lineTotal.multiplyRational(scaled, lineScaled);
}

function buildLines(
  order: Order,
  requested: readonly ReturnLineRequest[],
): Result<ReturnLine[], DomainError> {
  if (requested.length === 0) return err(OrderErrors.ReturnLinesInvalid({ reason: 'empty' }));
  const seen = new Set<string>();
  const out: ReturnLine[] = [];
  for (const request of requested) {
    const line = order.props.lines.find((l) => l.id === request.orderLineId);
    if (line === undefined || seen.has(request.orderLineId)) {
      return err(OrderErrors.ReturnLinesInvalid({ orderLineId: request.orderLineId }));
    }
    seen.add(request.orderLineId);
    if (request.quantityScaled <= 0n || request.quantityScaled > line.quantity.scaled) {
      return err(
        OrderErrors.ReturnLinesInvalid({ orderLineId: request.orderLineId, reason: 'quantity' }),
      );
    }
    out.push({
      orderLineId: line.id,
      quantity: Quantity.fromScaled(request.quantityScaled, line.quantity.unit),
      amount: refundShare(line.total, line.quantity.scaled, request.quantityScaled),
    });
  }
  return ok(out);
}

/** A customer's request to send back (part of) a delivered order, reviewed by the business. */
export class ReturnRequest {
  private readonly events = new EventCollector();

  private constructor(private state: ReturnRequestProps) {}

  /** Delivered, inside the return window, lines and quantities taken from the order. */
  static request(order: Order, input: NewReturnRequest): Result<ReturnRequest, DomainError> {
    const returnable = order.checkReturnable(input.now);
    if (!returnable.ok) return returnable;
    const reason = input.reason.trim();
    if (reason.length === 0 || reason.length > ORDER_LIMITS.maxReasonLength) {
      return err(
        OrderErrors.ReturnLinesInvalid({ field: 'reason', reason: '1 to 500 characters' }),
      );
    }
    const lines = buildLines(order, input.lines);
    if (!lines.ok) return lines;
    const request = new ReturnRequest({
      id: input.id,
      organizationId: order.props.organizationId,
      orderId: order.id,
      customerId: order.props.customerId,
      status: 'requested',
      reason,
      lines: lines.value,
      refundAmount: Money.sum(
        lines.value.map((l) => l.amount),
        order.props.currency,
      ),
      refundRoute: null,
      creditNoteId: null,
      refundId: null,
      decisionNote: null,
      requestedBy: input.requestedBy,
      decidedBy: null,
      requestedAt: input.now,
      decidedAt: null,
      completedAt: null,
      version: 1,
    });
    request.events.record(
      pendingEvent('OrderReturnRequested', {
        organizationId: request.state.organizationId,
        orderId: request.state.orderId,
        returnId: request.state.id,
        customerId: request.state.customerId,
        reason,
        refundAmount: request.state.refundAmount.toJSON(),
        requestedAt: input.now.toISOString(),
      }),
    );
    return ok(request);
  }

  static rehydrate(props: ReturnRequestProps): ReturnRequest {
    return new ReturnRequest(props);
  }

  get props(): ReturnRequestProps {
    return this.state;
  }

  get id(): ReturnRequestId {
    return this.state.id;
  }

  get isOpen(): boolean {
    return this.state.status === 'requested' || this.state.status === 'approved';
  }

  pullEvents(): PendingEvent[] {
    return this.events.pull();
  }

  approve(by: UserId, note: string | null, at: Date): Result<void, DomainError> {
    return this.decide('approve', by, note, at);
  }

  reject(by: UserId, note: string | null, at: Date): Result<void, DomainError> {
    return this.decide('reject', by, note, at);
  }

  complete(
    outcome: {
      readonly refundRoute: RefundRoute;
      readonly creditNoteId: CreditNoteId | null;
      readonly refundId: RefundId | null;
    },
    at: Date,
  ): Result<void, DomainError> {
    const next = returnStatusMachine.transition(this.state.status, 'complete');
    if (!next.ok) return next;
    this.state = { ...this.state, ...outcome, status: next.value, completedAt: at };
    return ok();
  }

  private decide(
    action: 'approve' | 'reject',
    by: UserId,
    note: string | null,
    at: Date,
  ): Result<void, DomainError> {
    const next = returnStatusMachine.transition(this.state.status, action);
    if (!next.ok) return next;
    this.state = {
      ...this.state,
      status: next.value,
      decisionNote: note,
      decidedBy: by,
      decidedAt: at,
    };
    this.events.record(
      pendingEvent('OrderReturnDecided', {
        organizationId: this.state.organizationId,
        orderId: this.state.orderId,
        returnId: this.state.id,
        customerId: this.state.customerId,
        decision: action === 'approve' ? 'approved' : 'rejected',
        note,
        decidedAt: at.toISOString(),
      }),
    );
    return ok();
  }
}
