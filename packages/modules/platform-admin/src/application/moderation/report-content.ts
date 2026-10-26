import { asId, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { validateReport } from '../../domain/moderation';
import {
  ReportContentInputSchema,
  type ModerationCaseDto,
  type ReportContentInput,
} from '../../contracts/moderation';
import { type PlatformAdminDeps } from '../deps';
import { toModerationCaseDto } from '../dto';
import { parseInput } from '../validate';

/**
 * The reporting port other modules depend on (reviews files review reports through it). Any
 * signed-in user may report; the reporter is always the context's actor. Limits: one open report
 * per reporter and subject (`ADMIN_REPORT_DUPLICATE`) and `report_rate_limit_per_hour` reports per
 * reporter per hour (`ADMIN_REPORT_RATE_LIMITED`), enforced atomically by the store.
 */
export interface ReportContent {
  execute(input: ReportContentInput, ctx: ActorContext): AsyncResult<ModerationCaseDto>;
}

export class ReportContentUseCase implements ReportContent {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'moderation'>) {}

  async execute(input: ReportContentInput, ctx: ActorContext): AsyncResult<ModerationCaseDto> {
    const reporter = requireActor(ctx);
    if (!reporter.ok) return reporter;
    const parsed = parseInput(ReportContentInputSchema, input);
    if (!parsed.ok) return parsed;
    const report = validateReport({
      subjectType: parsed.value.subjectType,
      subjectId: parsed.value.subjectId,
      organizationId: asId<'OrganizationId'>(parsed.value.organizationId),
      reporterUserId: reporter.value,
      reason: parsed.value.reason,
      details: parsed.value.details,
    });
    if (!report.ok) return report;
    const filed = await this.deps.moderation.fileReport(report.value);
    if (!filed.ok) return filed;
    return ok(toModerationCaseDto(filed.value));
  }
}
