import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { CreditNote, priorCredits } from '../domain/credit-note';
import { type CreditNoteDto, type InvoiceDto } from '../contracts/dtos';
import { IssueCreditNoteInputSchema, type IssueCreditNoteInput } from '../contracts/invoice-inputs';
import { PERMISSIONS, requireMember } from './access';
import { type SalesDeps } from './deps';
import { toCreditNoteDto, toInvoiceDto } from './dto';
import { loadInvoice } from './invoice-support';
import { moneyIn, parseInput, quantityOf, writeMeta } from './support';

/**
 * Issues a credit note against an issued invoice: returned goods (back to stock when `restock`)
 * and post-supply price adjustments, each priced from the invoice line it credits so the GST
 * credited equals the GST charged. Capped by what is left to credit; publishes `CreditNoteIssued`.
 */
export class IssueCreditNoteUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices' | 'creditNotes' | 'ids'>) {}

  async execute(
    input: IssueCreditNoteInput,
    ctx: ActorContext,
  ): AsyncResult<{ creditNote: CreditNoteDto; invoice: InvoiceDto }> {
    const orgId = requireMember(ctx, PERMISSIONS.void);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(IssueCreditNoteInputSchema, input);
    if (!parsed.ok) return parsed;
    const invoice = await loadInvoice(this.deps.invoices, ctx, orgId.value, parsed.value.invoiceId);
    if (!invoice.ok) return invoice;
    const currency = invoice.value.snapshot().currency;
    const earlier = await this.deps.creditNotes.listForInvoice(orgId.value, invoice.value.id);
    if (!earlier.ok) return earlier;
    const adjustments = [];
    for (const a of parsed.value.adjustments) {
      const taxable = moneyIn(a.taxable, currency);
      if (!taxable.ok) return taxable;
      adjustments.push({ invoiceLineId: a.invoiceLineId, taxable: taxable.value, description: a.description ?? null });
    }
    const planned = CreditNote.plan({
      id: asId<'CreditNoteId'>(this.deps.ids.next()),
      invoice: invoice.value,
      reason: parsed.value.reason,
      returns: parsed.value.returns.map((r) => ({
        invoiceLineId: r.invoiceLineId,
        quantity: quantityOf(r.quantity),
        restock: r.restock,
      })),
      adjustments,
      previous: priorCredits(
        earlier.value.flatMap((n) => n.snapshot().lines),
        currency,
      ),
      newLineId: () => this.deps.ids.next(),
      now: ctx.clock.now(),
      actorId: ctx.actorId,
    });
    if (!planned.ok) return planned;
    const issued = await this.deps.creditNotes.issue(
      { creditNote: planned.value, idempotencyKey: parsed.value.idempotencyKey },
      writeMeta(ctx),
    );
    if (!issued.ok) return issued;
    return ok({ creditNote: toCreditNoteDto(issued.value.creditNote), invoice: toInvoiceDto(issued.value.invoice) });
  }
}
