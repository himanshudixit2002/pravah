import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireWorker } from './access';
import { type CommitDrawUseCase } from './commit-draw';
import { type EngagementDeps } from './deps';
import { type RunDrawUseCase } from './run-draw';

export interface DueDrawsReport {
  readonly committed: number;
  readonly completed: number;
  readonly failed: readonly { readonly drawId: string; readonly code: string }[];
}

/**
 * Scheduled job (pg_cron → draw-runner): commits scheduled draws whose entries closed, runs committed
 * scheduled-mode draws whose time came, and resumes draws left running. One failure never stops the rest.
 */
export class RunDueDrawsUseCase {
  constructor(
    private readonly deps: Pick<EngagementDeps, 'draws' | 'logger'>,
    private readonly commit: CommitDrawUseCase,
    private readonly run: RunDrawUseCase,
  ) {}

  async execute(
    input: { readonly limit?: number | undefined },
    ctx: ActorContext,
  ): AsyncResult<DueDrawsReport> {
    const worker = requireWorker(ctx);
    if (!worker.ok) return worker;
    const now = ctx.clock.now();
    const due = await this.deps.draws.listDue(now, Math.min(Math.max(input.limit ?? 50, 1), 500));
    if (!due.ok) return due;
    let committed = 0;
    let completed = 0;
    const failed: { drawId: string; code: string }[] = [];
    for (const draw of due.value) {
      let current = draw;
      if (current.status === 'scheduled') {
        const result = await this.commit.commitFor(current, ctx);
        if (!result.ok) {
          failed.push({ drawId: draw.id, code: result.error.code });
          continue;
        }
        committed += 1;
        current = result.value;
      }
      const dueToRun =
        current.status === 'committed' && current.mode === 'scheduled' && current.isDue(now);
      if (current.status === 'running' || dueToRun) {
        const result = await this.run.runFor(current, ctx);
        if (result.ok) completed += 1;
        else failed.push({ drawId: draw.id, code: result.error.code });
      }
    }
    if (failed.length > 0) this.deps.logger.warn('due draws failed', { failed: failed.length });
    return ok({ committed, completed, failed });
  }
}
