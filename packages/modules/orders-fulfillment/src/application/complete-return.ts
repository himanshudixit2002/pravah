import {
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { CompleteReturnInputSchema, type CompleteReturnInput } from '../contracts/commands';
import { type ReturnRequestDto } from '../contracts/order-dto';
import { type Order } from '../domain/order';
import { type CreditNoteOutcome } from '../domain/ports';
import { returnStatusMachine, type ReturnRequest } from '../domain/return-request';
import { type RefundId, type RefundRoute } from '../domain/types';
import { businessActor, writeMeta } from './access';
import { type OrdersFulfillmentDeps } from './deps';
import { toReturnDto } from './dto';
import { loadReturn } from './load-return';
import { parseInput } from './validate';

type Deps = Pick<OrdersFulfillmentDeps, 'orders' | 'returns' | 'invoicing' | 'refunds'>;

/**
 * Completes an approved return: a credit note against the order's invoice (sales; it brings the
 * goods back when the invoice issued them), a refund through the gateway for online payments (or
 * an offline refund recorded on the order), stock back against the order's own issue otherwise,
 * and the order moves to `returned`. Each step is idempotent per return, so a retry finishes.
 */
export class CompleteReturnUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: CompleteReturnInput, ctx: ActorContext): AsyncResult<ReturnRequestDto> {
    const parsed = parseInput(CompleteReturnInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadReturn(this.deps, ctx, parsed.value.returnId);
    if (!loaded.ok) return loaded;
    const { request, order } = loaded.value;
    const completable = returnStatusMachine.transition(request.props.status, 'complete');
    if (!completable.ok) return completable;
    const returnable = order.check('return', businessActor(ctx));
    if (!returnable.ok) return returnable;
    const creditNote =
      order.props.invoiceId === null
        ? ok(null)
        : await this.deps.invoicing.creditReturn(order, request);
    if (!creditNote.ok) return creditNote;
    const refund = await this.refund(order, request);
    if (!refund.ok) return refund;
    const now = ctx.clock.now();
    const actor = businessActor(ctx);
    const completed = request.complete(
      {
        refundRoute: refund.value.route,
        creditNoteId: creditNote.value?.creditNoteId ?? null,
        refundId: refund.value.refundId,
      },
      now,
    );
    if (!completed.ok) return completed;
    if (refund.value.route === 'offline') {
      const recorded = order.recordRefund(request.props.refundAmount);
      if (!recorded.ok) return recorded;
    }
    const change = order.markReturned(actor, now, parsed.value.note);
    if (!change.ok) return change;
    const saved = await this.deps.returns.complete(
      order,
      request,
      change.value,
      stockBackByCreditNote(creditNote.value),
      writeMeta(ctx, actor),
    );
    return saved.ok ? ok(toReturnDto(saved.value.request)) : saved;
  }

  private async refund(
    order: Order,
    request: ReturnRequest,
  ): Promise<Result<{ route: RefundRoute; refundId: RefundId | null }, DomainError>> {
    const p = order.props;
    const paid = p.paymentStatus === 'paid' || p.paymentStatus === 'partially_refunded';
    if (!paid || request.props.refundAmount.isZero()) return ok({ route: 'none', refundId: null });
    if (p.paymentId === null) return ok({ route: 'offline', refundId: null });
    const refunded = await this.deps.refunds.refund({
      organizationId: p.organizationId,
      orderId: p.id,
      paymentId: p.paymentId,
      amount: request.props.refundAmount,
      reason: `Return of order ${p.number}: ${request.props.reason}`,
      idempotencyKey: `order-return:${request.id}`,
    });
    return refunded.ok ? ok({ route: 'gateway', refundId: refunded.value.refundId }) : refunded;
  }
}

function stockBackByCreditNote(creditNote: CreditNoteOutcome | null): boolean {
  return creditNote?.returnedStock ?? false;
}
