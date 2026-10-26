import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GetSalesTrendInputSchema,
  type GetSalesTrendInput,
  type SalesTrendDto,
} from '../../contracts/dashboard';
import { todayIn } from '../../domain/calendar';
import { netSales } from '../../domain/measures';
import { requireReportAccess, resolveScope } from '../access';
import { type ReportingDeps } from '../deps';
import { moneyDto } from '../dto';
import { parseInput, resolveRange } from '../validate';

/** Net sales, collections and refunds per day, week or month (months come from `mv_kpi_monthly`). */
export class GetSalesTrendQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'dashboard' | 'calendar'>) {}

  async execute(input: GetSalesTrendInput, ctx: ActorContext): AsyncResult<SalesTrendDto> {
    const org = requireReportAccess(ctx);
    if (!org.ok) return org;
    const parsed = parseInput(GetSalesTrendInputSchema, input);
    if (!parsed.ok) return parsed;
    const scope = resolveScope(ctx, parsed.value.branchId);
    if (!scope.ok) return scope;
    const { calendar } = this.deps;
    const range = resolveRange(parsed.value, todayIn(calendar, ctx.clock), calendar);
    if (!range.ok) return range;
    const series = await this.deps.dashboard.salesSeries(
      org.value,
      scope.value,
      range.value,
      parsed.value.granularity,
    );
    if (!series.ok) return series;
    const currency = calendar.currency;
    return ok({
      range: range.value,
      granularity: parsed.value.granularity,
      currency,
      points: series.value.map((point) => ({
        start: point.start,
        netSales: moneyDto(netSales(point.measures), currency),
        collected: moneyDto(point.measures.collected, currency),
        refunds: moneyDto(point.measures.refunds, currency),
        invoiceCount: point.measures.invoiceCount,
        orderCount: point.measures.orderCount,
      })),
    });
  }
}
