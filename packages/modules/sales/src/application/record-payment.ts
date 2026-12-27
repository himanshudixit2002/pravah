import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type PaymentOutcomeDto } from '../contracts/dtos';
import { RecordPaymentInputSchema, type RecordPaymentInput } from '../contracts/invoice-inputs';
import { PERMISSIONS, requireMember } from './access';
import { type SalesDeps } from './deps';
import { toInvoiceDto, toPaymentDto } from './dto';
import { loadInvoice } from './invoice-support';
import { moneyIn, orNull, parseInput, writeMeta } from './support';

/**
 * Records a partial or full payment (cash, UPI, card, bank transfer, cheque...). Overpaying is
 * refused; the invoice moves to partially paid or paid; `InvoicePaymentRecorded` (and
 * `InvoicePaid` when settled) are published by the unit of work. Retrying with the same
 * idempotency key records nothing twice.
 */
export class RecordPaymentUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices' | 'payments' | 'ids'>) {}

  async execute(input: RecordPaymentInput, ctx: ActorContext): AsyncResult<PaymentOutcomeDto> {
    const orgId = requireMember(ctx, PERMISSIONS.payment);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(RecordPaymentInputSchema, input);
    if (!parsed.ok) return parsed;
    const invoice = await loadInvoice(this.deps.invoices, ctx, orgId.value, parsed.value.invoiceId);
    if (!invoice.ok) return invoice;
    const amount = moneyIn(parsed.value.amount, invoice.value.snapshot().currency);
    if (!amount.ok) return amount;
    const recorded = await this.deps.payments.record(
      {
        id: asId<'PaymentRecordId'>(this.deps.ids.next()),
        organizationId: orgId.value,
        invoiceId: invoice.value.id,
        method: parsed.value.method,
        amount: amount.value,
        reference: orNull(parsed.value.reference),
        bankAccountId: orNull(parsed.value.bankAccountId),
        receivedAt: parsed.value.receivedAt ? new Date(parsed.value.receivedAt) : ctx.clock.now(),
        gatewayPaymentId: null,
        idempotencyKey: orNull(parsed.value.idempotencyKey),
        notes: orNull(parsed.value.notes),
      },
      writeMeta(ctx),
    );
    if (!recorded.ok) return recorded;
    return ok({ payment: toPaymentDto(recorded.value.payment), invoice: toInvoiceDto(recorded.value.invoice) });
  }
}
