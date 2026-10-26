import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { RefreshReadModelsInputSchema, type RefreshReadModelsInput } from '../contracts/analytics';
import { todayIn } from '../domain/calendar';
import { type LocalDate } from '../domain/local-date';
import { requireServiceContext } from './access';
import { type ReportingDeps } from './deps';
import { parseInput } from './validate';

/** Job (`receivables_snapshot`): receivables and payables ageing for one day, from the projections. */
export class SnapshotAgingUseCase {
  constructor(private readonly deps: Pick<ReportingDeps, 'maintenance' | 'calendar'>) {}

  async execute(
    input: RefreshReadModelsInput,
    ctx: ActorContext,
  ): AsyncResult<{ readonly day: LocalDate; readonly snapshots: number }> {
    const service = requireServiceContext(ctx, 'SnapshotAging');
    if (!service.ok) return service;
    const parsed = parseInput(RefreshReadModelsInputSchema, input);
    if (!parsed.ok) return parsed;
    const day = parsed.value.day ?? todayIn(this.deps.calendar, ctx.clock);
    const snapshots = await this.deps.maintenance.snapshotAging(day);
    return snapshots.ok ? ok({ day, snapshots: snapshots.value }) : snapshots;
  }
}
