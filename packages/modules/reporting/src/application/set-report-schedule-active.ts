import { CommonErrors, asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  SetReportScheduleActiveInputSchema,
  type ReportScheduleDto,
  type SetReportScheduleActiveInput,
} from '../contracts/reports';
import { ReportingErrors } from '../domain/errors';
import { PERMISSIONS, requireReportAccess } from './access';
import { type ReportingDeps } from './deps';
import { toScheduleDto } from './dto';
import { parseInput } from './validate';

/** Pauses or resumes a scheduled delivery under optimistic concurrency. */
export class SetReportScheduleActiveUseCase {
  constructor(private readonly deps: Pick<ReportingDeps, 'schedules'>) {}

  async execute(
    input: SetReportScheduleActiveInput,
    ctx: ActorContext,
  ): AsyncResult<ReportScheduleDto> {
    const org = requireReportAccess(ctx, PERMISSIONS.export);
    if (!org.ok) return org;
    const parsed = parseInput(SetReportScheduleActiveInputSchema, input);
    if (!parsed.ok) return parsed;
    const id = asId<'ReportScheduleId'>(parsed.value.scheduleId);
    const found = await this.deps.schedules.find(org.value, id);
    if (!found.ok) return found;
    if (found.value === null) return err(ReportingErrors.ScheduleNotFound({ scheduleId: id }));
    if (found.value.props.version !== parsed.value.expectedVersion) {
      return err(
        CommonErrors.Conflict({
          record: 'report_schedule',
          actual: found.value.props.version,
          expected: parsed.value.expectedVersion,
        }),
      );
    }
    const saved = await this.deps.schedules.save(
      found.value.setActive(parsed.value.active, ctx.clock.now()),
    );
    return saved.ok ? ok(toScheduleDto(saved.value)) : saved;
  }
}
