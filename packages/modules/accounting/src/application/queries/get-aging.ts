import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { isoDate } from '../../domain/dates';
import { AGING_BUCKETS, computeAging } from '../../domain/reports';
import { AgingInputSchema, type AgingDto, type AgingInput } from '../../contracts/reports';
import { type AccountingDeps } from '../deps';
import { toMoneyDto } from '../dto';
import { parseInput } from '../validate';
import { reportContext } from './report-base';

type Deps = Pick<AccountingDeps, 'accounts' | 'settings' | 'reports' | 'entitlements'>;

/** Receivable or payable aging (0-30 / 31-60 / 61-90 / 90+) with FIFO settlement per party. */
export class GetAgingQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: AgingInput, ctx: ActorContext): AsyncResult<AgingDto> {
    const parsed = parseInput(AgingInputSchema, input);
    if (!parsed.ok) return parsed;
    const c = await reportContext(this.deps, ctx);
    if (!c.ok) return c;
    const asOf = isoDate(parsed.value.asOf);
    const entries = await this.deps.reports.partyEntries(
      c.value.organizationId,
      parsed.value.partyType,
      asOf,
    );
    if (!entries.ok) return entries;
    const report = computeAging(entries.value, parsed.value.partyType, asOf, c.value.currency);
    const buckets = (b: typeof report.buckets) =>
      Object.fromEntries(AGING_BUCKETS.map((k) => [k, toMoneyDto(b[k])])) as AgingDto['buckets'];
    return ok({
      partyType: report.partyType,
      asOf: report.asOf,
      parties: report.parties.map((p) => ({
        partyId: p.partyId,
        buckets: buckets(p.buckets),
        total: toMoneyDto(p.total),
        openItems: p.openItems.map((i) => ({ ...i, outstanding: toMoneyDto(i.outstanding) })),
      })),
      buckets: buckets(report.buckets),
      total: toMoneyDto(report.total),
    });
  }
}
