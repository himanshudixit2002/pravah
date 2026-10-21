import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GstPeriodInputSchema,
  toHsnSummaryDto,
  type GstPeriodInput,
  type HsnSummaryDto,
} from '../contracts/gst-reports';
import { buildHsnSummary } from '../domain/hsn-summary';
import { TaxPeriod } from '../domain/tax-period';
import { type GstReportDeps } from './get-gstr1';
import { parseInput, requireReportAccess } from './support';

/** Table 12 of GSTR-1: outward supplies per HSN/SAC, rate and unit for one month. */
export class GetHsnSummaryQuery {
  constructor(private readonly deps: GstReportDeps) {}

  async execute(input: GstPeriodInput, ctx: ActorContext): AsyncResult<HsnSummaryDto> {
    const access = requireReportAccess(ctx);
    if (!access.ok) return access;
    const parsed = parseInput(GstPeriodInputSchema, input);
    if (!parsed.ok) return parsed;
    const period = TaxPeriod.create(parsed.value.period);
    if (!period.ok) return period;
    const entries = await this.deps.ledger.listByPeriod(access.value, period.value);
    if (!entries.ok) return entries;
    return ok(toHsnSummaryDto(buildHsnSummary(period.value, entries.value)));
  }
}
