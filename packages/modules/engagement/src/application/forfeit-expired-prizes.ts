import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ForfeitExpiredInputSchema,
  type ForfeitExpiredInput,
  type ForfeitReportDto,
} from '../contracts/winners';
import { requireWorker } from './access';
import { type EngagementDeps } from './deps';
import { parseInput } from './validate';
import { forfeitWinner } from './winner-support';

/**
 * Scheduled job: winners who did not claim by the deadline forfeit; each prize goes to the next
 * alternate (announced with a fresh claim window) or back to stock.
 */
export class ForfeitExpiredPrizesUseCase {
  constructor(
    private readonly deps: Pick<
      EngagementDeps,
      'winners' | 'prizes' | 'publisher' | 'ids' | 'logger'
    >,
  ) {}

  async execute(input: ForfeitExpiredInput, ctx: ActorContext): AsyncResult<ForfeitReportDto> {
    const worker = requireWorker(ctx);
    if (!worker.ok) return worker;
    const parsed = parseInput(ForfeitExpiredInputSchema, input);
    if (!parsed.ok) return parsed;
    const expired = await this.deps.winners.listExpired(ctx.clock.now(), parsed.value.limit ?? 200);
    if (!expired.ok) return expired;
    let forfeited = 0;
    let promoted = 0;
    for (const winner of expired.value) {
      const result = await forfeitWinner(this.deps, winner, 'deadline', null, ctx);
      if (!result.ok) {
        this.deps.logger.warn('forfeit failed', { winnerId: winner.id, code: result.error.code });
        continue;
      }
      forfeited += 1;
      if (result.value.replacement !== null) promoted += 1;
    }
    return ok({ forfeited, promoted, returnedToStock: forfeited - promoted });
  }
}
