import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ScheduleReportInputSchema,
  type ReportScheduleDto,
  type ScheduleReportInput,
} from '../contracts/reports';
import { ReportSchedule } from '../domain/schedule';
import { PERMISSIONS, requireReportAccess } from './access';
import { type ReportingDeps } from './deps';
import { toScheduleDto } from './dto';
import { type ReportRegistry } from './report-registry';
import { prepareReport, rendererFor } from './report-runner';
import { parseInput } from './validate';

/**
 * Schedules email delivery of a report (daily, weekly or monthly, at a local time). The creator
 * must be able to run the report and its parameters must be valid now, not at the first run.
 */
export class ScheduleReportUseCase {
  constructor(
    private readonly deps: Pick<ReportingDeps, 'schedules' | 'renderers' | 'calendar' | 'ids'>,
    private readonly registry: ReportRegistry,
  ) {}

  async execute(input: ScheduleReportInput, ctx: ActorContext): AsyncResult<ReportScheduleDto> {
    const org = requireReportAccess(ctx, PERMISSIONS.export);
    if (!org.ok) return org;
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(ScheduleReportInputSchema, input);
    if (!parsed.ok) return parsed;
    const v = parsed.value;
    const prepared = prepareReport(this.registry, v.reportId, v.params, ctx);
    if (!prepared.ok) return prepared;
    const renderer = rendererFor(this.deps.renderers, v.format);
    if (!renderer.ok) return renderer;
    const schedule = ReportSchedule.create({
      id: this.deps.ids.next<'ReportScheduleId'>(),
      organizationId: org.value,
      reportId: v.reportId,
      name: v.name,
      params: v.params,
      format: v.format,
      timing: {
        cadence: v.cadence,
        hour: v.hour,
        minute: v.minute,
        dayOfWeek: v.dayOfWeek ?? null,
        dayOfMonth: v.dayOfMonth ?? null,
        timeZone: v.timeZone ?? this.deps.calendar.timeZone,
      },
      recipients: v.recipients,
      createdBy: user.value,
      now: ctx.clock.now(),
    });
    if (!schedule.ok) return schedule;
    const saved = await this.deps.schedules.create(schedule.value);
    return saved.ok ? ok(toScheduleDto(saved.value)) : saved;
  }
}
