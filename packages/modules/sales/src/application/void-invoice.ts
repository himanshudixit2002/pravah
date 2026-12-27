import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type InvoiceDto } from '../contracts/dtos';
import { VoidInvoiceInputSchema, type VoidInvoiceInput } from '../contracts/invoice-inputs';
import { PERMISSIONS, checkVersion, requireMember } from './access';
import { type SalesDeps } from './deps';
import { toInvoiceDto } from './dto';
import { loadInvoice } from './invoice-support';
import { parseInput, writeMeta } from './support';

/**
 * Voids an invoice that received nothing (payments must be refunded and credited first). The row
 * stays forever; an issued invoice's stock comes back and `InvoiceVoided` lets accounting, tax,
 * customers and rewards reverse what they recorded.
 */
export class VoidInvoiceUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices'>) {}

  async execute(input: VoidInvoiceInput, ctx: ActorContext): AsyncResult<InvoiceDto> {
    const orgId = requireMember(ctx, PERMISSIONS.void);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(VoidInvoiceInputSchema, input);
    if (!parsed.ok) return parsed;
    const invoice = await loadInvoice(this.deps.invoices, ctx, orgId.value, parsed.value.invoiceId);
    if (!invoice.ok) return invoice;
    const version = checkVersion(invoice.value.version, parsed.value.expectedVersion, 'invoice');
    if (!version.ok) return version;
    // Domain rules first, so the caller gets the precise reason before any write.
    const probe = invoice.value.void(parsed.value.reason, ctx.clock.now());
    if (!probe.ok) return probe;
    const voided = await this.deps.invoices.void(
      {
        organizationId: orgId.value,
        invoiceId: invoice.value.id,
        reason: parsed.value.reason,
        expectedVersion: parsed.value.expectedVersion,
      },
      writeMeta(ctx),
    );
    return voided.ok ? ok(toInvoiceDto(voided.value)) : voided;
  }
}
