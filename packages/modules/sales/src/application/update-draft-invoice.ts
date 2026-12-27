import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { SalesErrors } from '../domain/errors';
import { type InvoiceDto } from '../contracts/dtos';
import { UpdateDraftInvoiceInputSchema, type UpdateDraftInvoiceInput } from '../contracts/invoice-inputs';
import { PERMISSIONS, checkVersion, requireBranch, requireMember } from './access';
import { type SalesDeps } from './deps';
import { buildContent } from './document-builder';
import { toInvoiceDto } from './dto';
import { loadInvoice } from './invoice-support';
import { parseInput, writeMeta } from './support';

type Deps = Pick<SalesDeps, 'invoices' | 'settings' | 'customers' | 'catalog' | 'ids' | 'tax'>;

/** Replaces a draft's content and re-prices it (tax recomputed through the tax module). */
export class UpdateDraftInvoiceUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: UpdateDraftInvoiceInput, ctx: ActorContext): AsyncResult<InvoiceDto> {
    const orgId = requireMember(ctx, PERMISSIONS.create);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdateDraftInvoiceInputSchema, input);
    if (!parsed.ok) return parsed;
    const invoice = await loadInvoice(this.deps.invoices, ctx, orgId.value, parsed.value.invoiceId);
    if (!invoice.ok) return invoice;
    if (invoice.value.status !== 'draft') return err(SalesErrors.InvoiceNotDraft());
    const version = checkVersion(invoice.value.version, parsed.value.expectedVersion, 'invoice');
    if (!version.ok) return version;
    const branch = requireBranch(ctx, parsed.value.branchId ?? null);
    if (!branch.ok) return branch;
    const built = await buildContent(this.deps, orgId.value, parsed.value);
    if (!built.ok) return built;
    const previous = invoice.value.snapshot();
    const replaced = invoice.value.replaceDraft(
      {
        ...built.value.content,
        paymentTermsDays:
          parsed.value.paymentTermsDays === undefined ? previous.paymentTermsDays : parsed.value.paymentTermsDays,
        appliedRewards: previous.appliedRewards,
      },
      ctx.clock.now(),
    );
    if (!replaced.ok) return replaced;
    const saved = await this.deps.invoices.saveDraft(invoice.value, parsed.value.expectedVersion, writeMeta(ctx));
    return saved.ok ? ok(toInvoiceDto(saved.value)) : saved;
  }
}
