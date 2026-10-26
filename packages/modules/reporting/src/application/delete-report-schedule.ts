import { asId, err, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  DeleteReportScheduleInputSchema,
  type DeleteReportScheduleInput,
} from '../contracts/reports';
import { ReportingErrors } from '../domain/errors';
import { PERMISSIONS, requireReportAccess } from './access';
import { type ReportingDeps } from './deps';
import { parseInput } from './validate';

/** Stops a scheduled delivery for good. */
export class DeleteReportScheduleUseCase {
  constructor(private readonly deps: Pick<ReportingDeps, 'schedules'>) {}

  async execute(input: DeleteReportScheduleInput, ctx: ActorContext): AsyncResult<void> {
    const org = requireReportAccess(ctx, PERMISSIONS.export);
    if (!org.ok) return org;
    const parsed = parseInput(DeleteReportScheduleInputSchema, input);
    if (!parsed.ok) return parsed;
    const id = asId<'ReportScheduleId'>(parsed.value.scheduleId);
    const found = await this.deps.schedules.find(org.value, id);
    if (!found.ok) return found;
    if (found.value === null) return err(ReportingErrors.ScheduleNotFound({ scheduleId: id }));
    return this.deps.schedules.delete(org.value, id);
  }
}
