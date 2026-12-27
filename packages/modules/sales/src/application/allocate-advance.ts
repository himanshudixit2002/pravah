import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { SalesErrors } from '../domain/errors';
import { type PaymentOutcomeDto } from '../contracts/dtos';
import { AllocateAdvanceInputSchema, type AllocateAdvanceInput } from '../contracts/invoice-inputs';
import { PERMISSIONS, requireMember } from './access';
import { type SalesDeps } from './deps';
import { toInvoiceDto, toPaymentDto } from './dto';
import { loadInvoice } from './invoice-support';
import { moneyIn, orNull, parseInput, writeMeta } from './support';

/**
 * Moves part of a customer's advance onto one of their invoices. The allocation is a payment of
 * the invoice (same method as the advance), so it publishes `InvoicePaymentRecorded`.
 */
export class AllocateAdvanceUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices' | 'payments' | 'ids'>) {}

  async execute(input: AllocateAdvanceInput, ctx: ActorContext): AsyncResult<PaymentOutcomeDto> {
    const orgId = requireMember(ctx, PERMISSIONS.payment);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(AllocateAdvanceInputSchema, input);
    if (!parsed.ok) return parsed;
    const invoice = await loadInvoice(this.deps.invoices, ctx, orgId.value, parsed.value.invoiceId);
    if (!invoice.ok) return invoice;
    const advance = await this.deps.payments.findById(orgId.value, asId(parsed.value.advanceId));
    if (!advance.ok) return advance;
    const a = advance.value?.snapshot();
    if (a === undefined || a.kind !== 'advance') {
      return err(SalesErrors.PaymentNotFound({ paymentId: parsed.value.advanceId }));
    }
    if (a.customerId !== invoice.value.snapshot().customerId) return err(SalesErrors.AdvanceCustomerMismatch());
    const amount = moneyIn(parsed.value.amount, invoice.value.snapshot().currency);
    if (!amount.ok) return amount;
    const allocated = await this.deps.payments.allocateAdvance(
      {
        id: asId<'PaymentRecordId'>(this.deps.ids.next()),
        organizationId: orgId.value,
        advanceId: a.id,
        invoiceId: invoice.value.id,
        amount: amount.value,
        idempotencyKey: orNull(parsed.value.idempotencyKey),
      },
      writeMeta(ctx),
    );
    if (!allocated.ok) return allocated;
    return ok({ payment: toPaymentDto(allocated.value.payment), invoice: toInvoiceDto(allocated.value.invoice) });
  }
}
