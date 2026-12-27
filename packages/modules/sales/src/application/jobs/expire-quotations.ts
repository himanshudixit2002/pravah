import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { localDate } from '../../domain/dates';
import { type JobReportDto } from '../../contracts/dtos';
import { JobInputSchema, type JobInput } from '../../contracts/document-inputs';
import { requireSystem } from '../access';
import { type SalesDeps } from '../deps';
import { parseInput, workerMeta } from '../support';

/** Sent quotations past their validity become expired (they can no longer be accepted). */
export class ExpireQuotationsJob {
  constructor(private readonly deps: Pick<SalesDeps, 'quotations' | 'clock'>) {}

  async execute(input: JobInput, ctx: ActorContext): AsyncResult<JobReportDto> {
    const allowed = requireSystem(ctx);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(JobInputSchema, input);
    if (!parsed.ok) return parsed;
    const asOf = parsed.value.asOf ? new Date(parsed.value.asOf) : this.deps.clock.now();
    const expired = await this.deps.quotations.listExpired(localDate(asOf), parsed.value.limit);
    if (!expired.ok) return expired;
    const meta = workerMeta(this.deps.clock, ctx.correlationId);
    const failed: JobReportDto['failed'] = [];
    for (const q of expired.value) {
      const p = q.snapshot();
      const moved = await this.deps.quotations.transition(p.organizationId, p.id, { event: 'expire' }, p.version, meta);
      if (!moved.ok) failed.push({ id: p.id, code: moved.error.code });
    }
    return ok({ processed: expired.value.length, succeeded: expired.value.length - failed.length, failed });
  }
}
