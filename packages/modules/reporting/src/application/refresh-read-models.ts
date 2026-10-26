import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RefreshReadModelsInputSchema,
  type RefreshReadModelsInput,
  type RefreshReportDto,
} from '../contracts/analytics';
import { todayIn } from '../domain/calendar';
import { requireServiceContext } from './access';
import { type ReportingDeps } from './deps';
import { parseInput } from './validate';

/**
 * Job (pg_cron → `report_refresh`, nightly and a few times a day): refreshes `mv_kpi_monthly`,
 * takes the ageing snapshots, recomputes campaign attribution and the platform gauges, and prunes
 * stock deltas that can no longer matter.
 */
export class RefreshReadModelsUseCase {
  constructor(private readonly deps: Pick<ReportingDeps, 'maintenance' | 'calendar'>) {}

  async execute(input: RefreshReadModelsInput, ctx: ActorContext): AsyncResult<RefreshReportDto> {
    const service = requireServiceContext(ctx, 'RefreshReadModels');
    if (!service.ok) return service;
    const parsed = parseInput(RefreshReadModelsInputSchema, input);
    if (!parsed.ok) return parsed;
    const report = await this.deps.maintenance.refresh(
      parsed.value.day ?? todayIn(this.deps.calendar, ctx.clock),
    );
    return report.ok ? ok({ ...report.value }) : report;
  }
}
