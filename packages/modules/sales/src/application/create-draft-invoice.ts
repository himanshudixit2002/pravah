import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { Invoice } from '../domain/invoice';
import { type InvoiceDto } from '../contracts/dtos';
import { CreateDraftInvoiceInputSchema, type CreateDraftInvoiceInput } from '../contracts/invoice-inputs';
import { PERMISSIONS, requireBranch, requireMember } from './access';
import { type SalesDeps } from './deps';
import { buildContent } from './document-builder';
import { toInvoiceDto } from './dto';
import { parseInput, writeMeta } from './support';

type Deps = Pick<SalesDeps, 'invoices' | 'settings' | 'customers' | 'catalog' | 'ids' | 'tax'>;

/**
 * Creates a draft tax invoice: lines completed from catalog snapshots, buyer snapshot, place of
 * supply, GST through the tax module with the organization's line/invoice rounding. Drafts carry
 * no number; `IssueInvoice` assigns one.
 */
export class CreateDraftInvoiceUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: CreateDraftInvoiceInput, ctx: ActorContext): AsyncResult<InvoiceDto> {
    const orgId = requireMember(ctx, PERMISSIONS.create);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateDraftInvoiceInputSchema, input);
    if (!parsed.ok) return parsed;
    const branch = requireBranch(ctx, parsed.value.branchId ?? null);
    if (!branch.ok) return branch;
    const built = await buildContent(this.deps, orgId.value, parsed.value);
    if (!built.ok) return built;
    const draft = Invoice.createDraft({
      ...built.value.content,
      id: asId<'InvoiceId'>(parsed.value.id ?? this.deps.ids.next()),
      organizationId: orgId.value,
      currency: built.value.settings.currency,
      isProforma: false,
      source: { type: 'manual', id: null, period: null },
      paymentTermsDays:
        parsed.value.paymentTermsDays === undefined ? built.value.settings.defaultDueDays : parsed.value.paymentTermsDays,
      appliedRewards: [],
      now: ctx.clock.now(),
      actorId: ctx.actorId,
    });
    if (!draft.ok) return draft;
    const saved = await this.deps.invoices.saveDraft(draft.value, null, writeMeta(ctx));
    return saved.ok ? ok(toInvoiceDto(saved.value)) : saved;
  }
}
