import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RecordRiskSignalInputSchema,
  type RecordRiskSignalInput,
  type RiskSignalDto,
} from '../../contracts/risk';
import { requireServiceContext } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toRiskSignalDto } from '../dto';
import { parseInput } from '../validate';

/**
 * `RiskSignalSink.record` behind a process boundary (an edge function relaying a signal from the
 * mobile claim flow). In-process producers call the sink port directly.
 */
export class RecordRiskSignalUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'riskSink'>) {}

  async execute(input: RecordRiskSignalInput, ctx: ActorContext): AsyncResult<RiskSignalDto> {
    const service = requireServiceContext(ctx);
    if (!service.ok) return service;
    const parsed = parseInput(RecordRiskSignalInputSchema, input);
    if (!parsed.ok) return parsed;
    const v = parsed.value;
    const recorded = await this.deps.riskSink.record({
      organizationId: v.organizationId === null ? null : asId<'OrganizationId'>(v.organizationId),
      kind: v.kind,
      subjectType: v.subjectType,
      subjectId: v.subjectId,
      customerId: v.customerId ? asId<'CustomerId'>(v.customerId) : null,
      score: v.score,
      details: v.details ?? {},
      source: v.source,
      dedupeKey: v.dedupeKey ?? null,
    });
    if (!recorded.ok) return recorded;
    return ok(toRiskSignalDto(recorded.value));
  }
}
