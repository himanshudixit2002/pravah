import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GetInsightsInputSchema,
  type GetInsightsInput,
  type InsightsDto,
} from '../../contracts/insights';
import { todayIn } from '../../domain/calendar';
import { addDays } from '../../domain/local-date';
import { requireReportAccess, resolveScope } from '../access';
import { type ReportingDeps } from '../deps';
import { toInsightDto } from '../dto';
import { parseInput } from '../validate';

/** Anomaly alerts (sales drop, stock-outs, unusual refund rate) for one day, yesterday by default. */
export class GetInsightsQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'insights' | 'calendar'>) {}

  async execute(input: GetInsightsInput, ctx: ActorContext): AsyncResult<InsightsDto> {
    const org = requireReportAccess(ctx);
    if (!org.ok) return org;
    const parsed = parseInput(GetInsightsInputSchema, input);
    if (!parsed.ok) return parsed;
    const scope = resolveScope(ctx, parsed.value.branchId);
    if (!scope.ok) return scope;
    const day = parsed.value.day ?? addDays(todayIn(this.deps.calendar, ctx.clock), -1);
    const alerts = await this.deps.insights.alerts({
      organizationId: org.value,
      scope: scope.value,
      day,
    });
    if (!alerts.ok) return alerts;
    return ok({ day, alerts: alerts.value.map(toInsightDto) });
  }
}
