import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GstPeriodInputSchema,
  toGstr1SummaryDto,
  type GstPeriodInput,
  type Gstr1SummaryDto,
} from '../contracts/gst-reports';
import { buildGstr1Summary } from '../domain/gstr1';
import { type GstLedgerRepository } from '../domain/ports';
import { TaxPeriod } from '../domain/tax-period';
import { parseInput, requireReportAccess } from './support';

export interface GstReportDeps {
  readonly ledger: GstLedgerRepository;
}

/** GSTR-1 (outward supplies) for one month, built from the organization's GST ledger rows. */
export class GetGstr1Query {
  constructor(private readonly deps: GstReportDeps) {}

  async execute(input: GstPeriodInput, ctx: ActorContext): AsyncResult<Gstr1SummaryDto> {
    const access = requireReportAccess(ctx);
    if (!access.ok) return access;
    const parsed = parseInput(GstPeriodInputSchema, input);
    if (!parsed.ok) return parsed;
    const period = TaxPeriod.create(parsed.value.period);
    if (!period.ok) return period;
    const entries = await this.deps.ledger.listByPeriod(access.value, period.value);
    if (!entries.ok) return entries;
    return ok(toGstr1SummaryDto(buildGstr1Summary(period.value, entries.value)));
  }
}
