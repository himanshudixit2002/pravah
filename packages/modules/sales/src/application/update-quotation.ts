import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type QuotationDto } from '../contracts/dtos';
import { UpdateQuotationInputSchema, type UpdateQuotationInput } from '../contracts/document-inputs';
import { PERMISSIONS, checkVersion, requireBranch, requireMember } from './access';
import { type SalesDeps } from './deps';
import { buildContent } from './document-builder';
import { loadQuotation } from './document-support';
import { toQuotationDto } from './dto';
import { orNull, parseInput, writeMeta } from './support';

type Deps = Pick<SalesDeps, 'quotations' | 'settings' | 'customers' | 'catalog' | 'ids' | 'tax'>;

/** Replaces a draft quotation's content and re-prices it. */
export class UpdateQuotationUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: UpdateQuotationInput, ctx: ActorContext): AsyncResult<QuotationDto> {
    const orgId = requireMember(ctx, PERMISSIONS.quotation);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdateQuotationInputSchema, input);
    if (!parsed.ok) return parsed;
    const quotation = await loadQuotation(this.deps, ctx, orgId.value, parsed.value.quotationId);
    if (!quotation.ok) return quotation;
    const version = checkVersion(quotation.value.version, parsed.value.expectedVersion, 'quotation');
    if (!version.ok) return version;
    const branch = requireBranch(ctx, parsed.value.branchId ?? null);
    if (!branch.ok) return branch;
    const built = await buildContent(this.deps, orgId.value, parsed.value);
    if (!built.ok) return built;
    const replaced = quotation.value.replace(built.value.content, orNull(parsed.value.validUntil), ctx.clock.now());
    if (!replaced.ok) return replaced;
    const saved = await this.deps.quotations.saveDraft(quotation.value, parsed.value.expectedVersion, writeMeta(ctx));
    return saved.ok ? ok(toQuotationDto(saved.value)) : saved;
  }
}
