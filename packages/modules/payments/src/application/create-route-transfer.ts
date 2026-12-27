import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type TransferDto } from '../contracts/dtos';
import { CreateRouteTransferInputSchema } from '../contracts/inputs';
import { PaymentErrors } from '../domain/errors';
import { PRAVAH_NOTES } from '../domain/notes';
import { splitForRoute, type Transfer } from '../domain/transfer';
import { requireOperator } from './access';
import { loadPayment } from './checkout';
import { parseInput, type PaymentsDeps } from './deps';
import { toTransferDto } from './dto';

/**
 * Route settlement (ADR-0009): once a business collection is captured on the platform account, its
 * amount (less processed refunds and the platform's collection fee) moves to the organization's
 * linked account. One transfer per payment: the row is reserved before the gateway call, and the
 * `transfer.*` webhooks (matched by gateway id or by our id in the notes) settle it.
 */
export class CreateRouteTransferUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<TransferDto> {
    const allowed = requireOperator(ctx);
    if (!allowed.ok) return allowed;
    const input = parseInput(CreateRouteTransferInputSchema, raw);
    if (!input.ok) return input;
    const payment = await loadPayment(this.deps, input.value.paymentId);
    if (!payment.ok) return payment;
    const p = payment.value.props;
    if (
      p.flow !== 'business_collection' ||
      p.collectionMode !== 'route' ||
      p.status !== 'captured' ||
      p.gatewayPaymentId === null
    ) {
      return err(PaymentErrors.TransferNotApplicable({ paymentId: p.id, status: p.status }));
    }
    const account = await this.deps.accounts.find(p.organizationId);
    if (!account.ok) return account;
    if (account.value?.status !== 'active' || account.value.linkedAccountId === null) {
      return err(PaymentErrors.CollectionsNotActive({ organizationId: p.organizationId }));
    }
    const split = splitForRoute(
      p.amount.subtract(payment.value.refunded()),
      this.deps.config.platformFeeBasisPoints,
    );
    const meta = { actorId: ctx.actorId, correlationId: ctx.correlationId };
    const draft: Transfer = {
      id: this.deps.ids.next<'TransferId'>(),
      organizationId: p.organizationId,
      paymentId: p.id,
      provider: p.provider,
      linkedAccountId: account.value.linkedAccountId,
      gatewayTransferId: null,
      amount: split.transfer,
      platformFee: split.platformFee,
      status: 'pending',
      processedAt: null,
      failureReason: null,
      createdAt: ctx.clock.now(),
    };
    const reserved = await this.deps.transfers.reserve(draft, meta);
    if (!reserved.ok) return reserved;
    const transfer = reserved.value.transfer;
    if (!reserved.value.created || !transfer.amount.isPositive()) {
      // Already requested once (its webhook settles it), or nothing is left to move.
      return ok(toTransferDto(transfer));
    }
    const created = await this.deps.gateways.platform().createTransfer({
      gatewayPaymentId: p.gatewayPaymentId,
      linkedAccountId: transfer.linkedAccountId,
      amount: transfer.amount,
      notes: {
        [PRAVAH_NOTES.transferId]: transfer.id,
        [PRAVAH_NOTES.paymentId]: p.id,
        [PRAVAH_NOTES.organizationId]: p.organizationId,
      },
    });
    if (!created.ok) {
      if (created.error.code === PaymentErrors.GatewayRejected.code) {
        await this.deps.transfers.complete({
          transferId: transfer.id,
          gatewayTransferId: null,
          status: 'failed',
          processedAt: null,
          failureReason: created.error.message,
          ...meta,
        });
      }
      return created;
    }
    const completed = await this.deps.transfers.complete({
      transferId: transfer.id,
      gatewayTransferId: created.value.gatewayTransferId,
      status: created.value.status,
      processedAt: created.value.processedAt,
      failureReason: null,
      ...meta,
    });
    return completed.ok ? ok(toTransferDto(completed.value)) : completed;
  }
}
