import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GstPeriodInputSchema,
  toGstr3bSummaryDto,
  type GstPeriodInput,
  type Gstr3bSummaryDto,
} from '../contracts/gst-reports';
import { buildGstr3bSummary } from '../domain/gstr3b';
import { TaxPeriod } from '../domain/tax-period';
import { type GstReportDeps } from './get-gstr1';
import { parseInput, requireReportAccess } from './support';

/** GSTR-3B (summary return) for one month: outward liability, ITC and the statutory set-off. */
export class GetGstr3bQuery {
  constructor(private readonly deps: GstReportDeps) {}

  async execute(input: GstPeriodInput, ctx: ActorContext): AsyncResult<Gstr3bSummaryDto> {
    const access = requireReportAccess(ctx);
    if (!access.ok) return access;
    const parsed = parseInput(GstPeriodInputSchema, input);
    if (!parsed.ok) return parsed;
    const period = TaxPeriod.create(parsed.value.period);
    if (!period.ok) return period;
    const entries = await this.deps.ledger.listByPeriod(access.value, period.value);
    if (!entries.ok) return entries;
    return ok(toGstr3bSummaryDto(buildGstr3bSummary(period.value, entries.value)));
  }
}
