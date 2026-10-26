import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type ReportScheduleDto } from '../../contracts/reports';
import { PERMISSIONS, requireReportAccess } from '../access';
import { type ReportingDeps } from '../deps';
import { toScheduleDto } from '../dto';

/** Every scheduled delivery of the organization (`report.export`). */
export class ListReportSchedulesQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'schedules'>) {}

  async execute(ctx: ActorContext): AsyncResult<readonly ReportScheduleDto[]> {
    const org = requireReportAccess(ctx, PERMISSIONS.export);
    if (!org.ok) return org;
    const schedules = await this.deps.schedules.list(org.value);
    return schedules.ok ? ok(schedules.value.map(toScheduleDto)) : schedules;
  }
}
