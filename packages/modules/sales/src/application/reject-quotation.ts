import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type QuotationDto } from '../contracts/dtos';
import { RejectQuotationInputSchema, type RejectQuotationInput } from '../contracts/document-inputs';
import { PERMISSIONS, checkVersion, requireMember } from './access';
import { type SalesDeps } from './deps';
import { loadQuotation } from './document-support';
import { toQuotationDto } from './dto';
import { orNull, parseInput, writeMeta } from './support';

/** Records that the customer declined a sent quotation, with an optional reason. */
export class RejectQuotationUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'quotations'>) {}

  async execute(input: RejectQuotationInput, ctx: ActorContext): AsyncResult<QuotationDto> {
    const orgId = requireMember(ctx, PERMISSIONS.quotation);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(RejectQuotationInputSchema, input);
    if (!parsed.ok) return parsed;
    const quotation = await loadQuotation(this.deps, ctx, orgId.value, parsed.value.quotationId);
    if (!quotation.ok) return quotation;
    const version = checkVersion(quotation.value.version, parsed.value.expectedVersion, 'quotation');
    if (!version.ok) return version;
    const reason = orNull(parsed.value.reason);
    const probe = quotation.value.reject(reason, ctx.clock.now());
    if (!probe.ok) return probe;
    const rejected = await this.deps.quotations.transition(
      orgId.value,
      quotation.value.id,
      { event: 'reject', reason },
      parsed.value.expectedVersion,
      writeMeta(ctx),
    );
    return rejected.ok ? ok(toQuotationDto(rejected.value)) : rejected;
  }
}
