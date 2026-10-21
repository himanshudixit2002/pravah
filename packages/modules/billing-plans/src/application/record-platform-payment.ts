import { Money, asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RecordPlatformPaymentInputSchema,
  type RecordPlatformPaymentInput,
} from '../contracts/inputs';
import { toBillingInvoiceDto } from '../contracts/mappers';
import { type RecordPlatformPaymentResultDto } from '../contracts/schemas';
import { type BillingInvoiceRepository } from '../domain/ports';
import { requireOperator } from './authorization';
import { parseInput } from './deps';

/**
 * Called by the payments module (webhook worker) when a platform-billing payment is captured: marks
 * the invoice paid and ends dunning in one transaction. Safe to call again with the same payment.
 */
export class RecordPlatformPaymentUseCase {
  constructor(private readonly invoices: BillingInvoiceRepository) {}

  async execute(
    input: RecordPlatformPaymentInput,
    ctx: ActorContext,
  ): AsyncResult<RecordPlatformPaymentResultDto> {
    const parsed = parseInput(RecordPlatformPaymentInputSchema, input);
    if (!parsed.ok) return parsed;
    const allowed = requireOperator(ctx);
    if (!allowed.ok) return allowed;
    const byInvoice = parsed.value.referenceType === 'invoice';
    const result = await this.invoices.recordPayment({
      organizationId: asId<'OrganizationId'>(parsed.value.organizationId),
      invoiceId: byInvoice ? asId<'BillingInvoiceId'>(parsed.value.referenceId) : null,
      subscriptionId: byInvoice ? null : asId<'SubscriptionId'>(parsed.value.referenceId),
      paymentId: asId<'PaymentId'>(parsed.value.paymentId),
      amount: Money.fromJSON(parsed.value.amount),
      paidAt: new Date(parsed.value.paidAt),
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    if (!result.ok) return result;
    return ok({
      invoice: toBillingInvoiceDto(result.value.invoice),
      changed: result.value.changed,
      subscriptionRecovered: result.value.subscriptionRecovered,
    });
  }
}
