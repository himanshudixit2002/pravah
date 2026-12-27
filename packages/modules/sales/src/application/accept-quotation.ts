import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { localDate } from '../domain/dates';
import { type QuotationDto } from '../contracts/dtos';
import { QuotationActionInputSchema, type QuotationActionInput } from '../contracts/document-inputs';
import { PERMISSIONS, checkVersion, requireMember } from './access';
import { type SalesDeps } from './deps';
import { loadQuotation } from './document-support';
import { toQuotationDto } from './dto';
import { parseInput, writeMeta } from './support';

/** Records the customer's acceptance of a sent quotation; refused once it has expired. */
export class AcceptQuotationUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'quotations' | 'settings'>) {}

  async execute(input: QuotationActionInput, ctx: ActorContext): AsyncResult<QuotationDto> {
    const orgId = requireMember(ctx, PERMISSIONS.quotation);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(QuotationActionInputSchema, input);
    if (!parsed.ok) return parsed;
    const quotation = await loadQuotation(this.deps, ctx, orgId.value, parsed.value.quotationId);
    if (!quotation.ok) return quotation;
    const version = checkVersion(quotation.value.version, parsed.value.expectedVersion, 'quotation');
    if (!version.ok) return version;
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    const now = ctx.clock.now();
    const probe = quotation.value.accept(localDate(now, settings.value.timezone), now);
    if (!probe.ok) return probe;
    const accepted = await this.deps.quotations.transition(
      orgId.value,
      quotation.value.id,
      { event: 'accept' },
      parsed.value.expectedVersion,
      writeMeta(ctx),
    );
    return accepted.ok ? ok(toQuotationDto(accepted.value)) : accepted;
  }
}
