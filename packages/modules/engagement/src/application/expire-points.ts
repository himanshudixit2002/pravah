import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type ExpirePointsReportDto } from '../contracts/loyalty';
import { requireWorker } from './access';
import { type EngagementDeps } from './deps';
import { publishFrom } from './events';

/**
 * Scheduled job (pg_cron, daily): every lot whose expiry passed loses its remaining points, oldest
 * first, one `expire` ledger row per lot. Idempotent: an expired lot has nothing left. Emits
 * `PointsExpired` (accounting releases the liability).
 */
export class ExpirePointsUseCase {
  constructor(private readonly deps: Pick<EngagementDeps, 'accounts' | 'publisher' | 'ids'>) {}

  async execute(
    input: { readonly limit?: number | undefined },
    ctx: ActorContext,
  ): AsyncResult<ExpirePointsReportDto> {
    const worker = requireWorker(ctx);
    if (!worker.ok) return worker;
    const writes = await this.deps.accounts.expireDue(
      ctx.clock.now(),
      Math.min(Math.max(input.limit ?? 1000, 1), 10_000),
    );
    if (!writes.ok) return writes;
    await publishFrom(
      this.deps,
      ctx,
      writes.value.map((w) => w.account),
    );
    const entries = writes.value.flatMap((w) => w.entries);
    return ok({
      accounts: new Set(entries.map((e) => e.customerId)).size,
      entries: entries.length,
      points: entries.reduce((sum, e) => sum - e.delta, 0),
    });
  }
}
