import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { quotationMachine } from '../domain/quotation';
import { type QuotationDto } from '../contracts/dtos';
import { QuotationActionInputSchema, type QuotationActionInput } from '../contracts/document-inputs';
import { PERMISSIONS, checkVersion, requireMember } from './access';
import { type SalesDeps } from './deps';
import { loadQuotation } from './document-support';
import { toQuotationDto } from './dto';
import { parseInput, writeMeta } from './support';

/** Numbers a draft quotation (series `quotation`) and marks it sent. */
export class SendQuotationUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'quotations'>) {}

  async execute(input: QuotationActionInput, ctx: ActorContext): AsyncResult<QuotationDto> {
    const orgId = requireMember(ctx, PERMISSIONS.quotation);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(QuotationActionInputSchema, input);
    if (!parsed.ok) return parsed;
    const quotation = await loadQuotation(this.deps, ctx, orgId.value, parsed.value.quotationId);
    if (!quotation.ok) return quotation;
    const version = checkVersion(quotation.value.version, parsed.value.expectedVersion, 'quotation');
    if (!version.ok) return version;
    const allowed = quotationMachine.transition(quotation.value.status, 'send');
    if (!allowed.ok) return allowed;
    const sent = await this.deps.quotations.transition(
      orgId.value,
      quotation.value.id,
      { event: 'send' },
      parsed.value.expectedVersion,
      writeMeta(ctx),
    );
    return sent.ok ? ok(toQuotationDto(sent.value)) : sent;
  }
}
