import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type InvoiceDto } from '../contracts/dtos';
import { WriteOffInvoiceInputSchema, type WriteOffInvoiceInput } from '../contracts/invoice-inputs';
import { PERMISSIONS, checkVersion, requireMember } from './access';
import { type SalesDeps } from './deps';
import { toInvoiceDto } from './dto';
import { loadInvoice } from './invoice-support';
import { parseInput, writeMeta } from './support';

/**
 * Writes off the whole unpaid balance (bad debt, a small residue), which settles the invoice:
 * `InvoiceWrittenOff` then `InvoicePaid`. Needs `invoice.void`, the permission for reversals.
 */
export class WriteOffInvoiceUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices'>) {}

  async execute(input: WriteOffInvoiceInput, ctx: ActorContext): AsyncResult<InvoiceDto> {
    const orgId = requireMember(ctx, PERMISSIONS.void);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(WriteOffInvoiceInputSchema, input);
    if (!parsed.ok) return parsed;
    const invoice = await loadInvoice(this.deps.invoices, ctx, orgId.value, parsed.value.invoiceId);
    if (!invoice.ok) return invoice;
    const version = checkVersion(invoice.value.version, parsed.value.expectedVersion, 'invoice');
    if (!version.ok) return version;
    const probe = invoice.value.writeOff(ctx.clock.now());
    if (!probe.ok) return probe;
    const written = await this.deps.invoices.writeOff(
      {
        organizationId: orgId.value,
        invoiceId: invoice.value.id,
        reason: parsed.value.reason,
        expectedVersion: parsed.value.expectedVersion,
      },
      writeMeta(ctx),
    );
    return written.ok ? ok(toInvoiceDto(written.value)) : written;
  }
}
