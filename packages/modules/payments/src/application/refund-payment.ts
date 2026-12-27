import { err, ok, type ActorContext, type AsyncResult, type Money } from '@pravah/kernel';
import { type RefundResultDto } from '../contracts/dtos';
import { RefundInputSchema } from '../contracts/inputs';
import { PaymentErrors } from '../domain/errors';
import { PRAVAH_NOTES } from '../domain/notes';
import { type Payment } from '../domain/payment';
import { type RefundProps } from '../domain/refund';
import { requireCollector, requireOperator } from './access';
import { accountFor, gatewayFor, loadPayment, notesOf } from './checkout';
import { moneyFromInput, parseInput, type PaymentsDeps } from './deps';
import { toPaymentDto, toRefundDto } from './dto';

/**
 * Full or partial refund. The refund is reserved first under the payment's row lock
 * (`payments_record_refund`: never more than what is left), then asked of the gateway, then its
 * answer recorded (`payments_settle_refund`), which emits `PaymentRefunded` once processed; rewards
 * claw back and accounting posts from that event. A gateway that cannot be reached leaves the refund
 * pending: the `refund.processed` webhook settles it, so a retry never refunds twice.
 */
export class RefundPaymentUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<RefundResultDto> {
    const input = parseInput(RefundInputSchema, raw);
    if (!input.ok) return input;
    const payment = await loadPayment(this.deps, input.value.paymentId);
    if (!payment.ok) return payment;
    const p = payment.value.props;
    // Platform billing refunds are the platform's call; business refunds need payment.record.
    const allowed =
      p.flow === 'platform_billing'
        ? requireOperator(ctx)
        : requireCollector(ctx, p.organizationId);
    if (!allowed.ok) return allowed;
    const requested = input.value.amount
      ? moneyFromInput(input.value.amount)
      : ok(payment.value.refundable());
    if (!requested.ok) return requested;
    const reserved = await this.deps.payments.reserveRefund({
      paymentId: p.id,
      request: {
        refundId: this.deps.ids.next<'RefundId'>(),
        amount: requested.value,
        reason: input.value.reason,
        idempotencyKey: input.value.idempotencyKey,
        createdBy: ctx.actorId,
        at: ctx.clock.now(),
      },
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    if (!reserved.ok) return reserved;
    const { refund } = reserved.value;
    if (refund === null) return err(PaymentErrors.RefundNotFound({ paymentId: p.id }));
    if (refund.status !== 'pending' || refund.gatewayRefundId !== null) {
      return ok(this.result(reserved.value.payment, refund));
    }
    if (!reserved.value.changed) {
      // A repeat of a refund whose gateway call may already have happened: wait for its webhook.
      return err(PaymentErrors.RefundInProgress({ refundId: refund.id }));
    }
    return this.askGateway(reserved.value.payment, refund, requested.value, ctx);
  }

  private async askGateway(
    payment: Payment,
    refund: RefundProps,
    amount: Money,
    ctx: ActorContext,
  ): AsyncResult<RefundResultDto> {
    const p = payment.props;
    if (p.gatewayPaymentId === null) return err(PaymentErrors.NotRefundable({ paymentId: p.id }));
    const account = await accountFor(this.deps, payment);
    if (!account.ok) return account;
    const gateway = await gatewayFor(this.deps, payment, account.value);
    if (!gateway.ok) return gateway;
    const transfer =
      p.collectionMode === 'route' ? await this.deps.transfers.findByPayment(p.id) : ok(null);
    if (!transfer.ok) return transfer;
    const answer = await gateway.value.createRefund({
      gatewayPaymentId: p.gatewayPaymentId,
      amount,
      receipt: refund.id,
      notes: { ...notesOf(payment), [PRAVAH_NOTES.refundId]: refund.id },
      reverseTransfers: transfer.value !== null && transfer.value.status === 'processed',
    });
    if (!answer.ok) {
      if (answer.error.code === PaymentErrors.GatewayRejected.code) {
        // A definite "no" releases the reservation.
        await this.deps.payments.settleRefund({
          paymentId: p.id,
          settlement: {
            refundId: refund.id,
            gatewayRefundId: null,
            amount,
            outcome: 'failed',
            failureReason: answer.error.message,
            reason: null,
            at: ctx.clock.now(),
            newRefundId: refund.id,
          },
          actorId: ctx.actorId,
          correlationId: ctx.correlationId,
        });
      }
      return answer;
    }
    const settled = await this.deps.payments.settleRefund({
      paymentId: p.id,
      settlement: {
        refundId: refund.id,
        gatewayRefundId: answer.value.gatewayRefundId,
        amount: answer.value.amount,
        outcome: answer.value.status,
        failureReason: answer.value.status === 'failed' ? 'refused by the payment provider' : null,
        reason: null,
        at: answer.value.processedAt ?? ctx.clock.now(),
        newRefundId: refund.id,
      },
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    if (!settled.ok) return settled;
    return ok(this.result(settled.value.payment, settled.value.refund ?? refund));
  }

  private result(payment: Payment, refund: RefundProps): RefundResultDto {
    return { payment: toPaymentDto(payment), refund: toRefundDto(refund) };
  }
}
