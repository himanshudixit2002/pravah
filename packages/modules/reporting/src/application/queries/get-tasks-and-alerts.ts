import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GetTasksAndAlertsInputSchema,
  type GetTasksAndAlertsInput,
} from '../../contracts/dashboard';
import { type TasksAndAlertsDto } from '../../contracts/insights';
import { todayIn } from '../../domain/calendar';
import { addDays } from '../../domain/local-date';
import { requireReportAccess, resolveScope } from '../access';
import { type ReportingDeps } from '../deps';
import { toInsightDto } from '../dto';
import { parseInput } from '../validate';

/**
 * What needs the owner's attention: open orders, claims waiting for review, low stock and
 * stock-outs, plus the anomaly alerts for yesterday (the last complete day).
 */
export class GetTasksAndAlertsQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'dashboard' | 'insights' | 'calendar'>) {}

  async execute(input: GetTasksAndAlertsInput, ctx: ActorContext): AsyncResult<TasksAndAlertsDto> {
    const org = requireReportAccess(ctx);
    if (!org.ok) return org;
    const parsed = parseInput(GetTasksAndAlertsInputSchema, input);
    if (!parsed.ok) return parsed;
    const scope = resolveScope(ctx, parsed.value.branchId);
    if (!scope.ok) return scope;
    const yesterday = addDays(todayIn(this.deps.calendar, ctx.clock), -1);
    const [counts, alerts] = await Promise.all([
      this.deps.dashboard.taskCounts(org.value, scope.value),
      this.deps.insights.alerts({ organizationId: org.value, scope: scope.value, day: yesterday }),
    ]);
    if (!counts.ok) return counts;
    if (!alerts.ok) return alerts;
    const c = counts.value;
    return ok({
      tasks: [
        { kind: 'orders_to_confirm' as const, count: c.ordersToConfirm },
        { kind: 'orders_to_fulfil' as const, count: c.ordersToFulfil },
        { kind: 'claims_to_review' as const, count: c.claimsToReview },
        { kind: 'low_stock' as const, count: c.lowStockItems },
        { kind: 'stock_out' as const, count: c.stockOuts },
      ],
      alerts: alerts.value.map(toInsightDto),
    });
  }
}
