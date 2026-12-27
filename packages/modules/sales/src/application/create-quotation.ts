import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { Quotation } from '../domain/quotation';
import { type QuotationDto } from '../contracts/dtos';
import { CreateQuotationInputSchema, type CreateQuotationInput } from '../contracts/document-inputs';
import { PERMISSIONS, requireBranch, requireMember } from './access';
import { type SalesDeps } from './deps';
import { buildContent } from './document-builder';
import { toQuotationDto } from './dto';
import { orNull, parseInput, writeMeta } from './support';

type Deps = Pick<SalesDeps, 'quotations' | 'settings' | 'customers' | 'catalog' | 'ids' | 'tax'>;

/** A priced offer, as a draft; `SendQuotation` numbers it and sends it. */
export class CreateQuotationUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: CreateQuotationInput, ctx: ActorContext): AsyncResult<QuotationDto> {
    const orgId = requireMember(ctx, PERMISSIONS.quotation);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateQuotationInputSchema, input);
    if (!parsed.ok) return parsed;
    const branch = requireBranch(ctx, parsed.value.branchId ?? null);
    if (!branch.ok) return branch;
    const built = await buildContent(this.deps, orgId.value, parsed.value);
    if (!built.ok) return built;
    const quotation = Quotation.create({
      ...built.value.content,
      id: asId<'QuotationId'>(parsed.value.id ?? this.deps.ids.next()),
      organizationId: orgId.value,
      currency: built.value.settings.currency,
      validUntil: orNull(parsed.value.validUntil),
      now: ctx.clock.now(),
      actorId: ctx.actorId,
    });
    if (!quotation.ok) return quotation;
    const saved = await this.deps.quotations.saveDraft(quotation.value, null, writeMeta(ctx));
    return saved.ok ? ok(toQuotationDto(saved.value)) : saved;
  }
}
