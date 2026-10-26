import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { JobInputSchema, type JobInput } from '../contracts/directory';
import { requireServiceRole } from './access';
import { type MarketplaceDeps } from './deps';
import { parseInput } from './validate';

export const DEFAULT_REFRESH_BATCH = 200;

/**
 * Job (service role): company profile and branch edits raise no event, so every few minutes the
 * worker refreshes the directory rows whose organization or branches changed since their last
 * refresh. Returns how many rows were rebuilt.
 */
export class RefreshStaleListingsUseCase {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'directory'>) {}

  async execute(input: JobInput, ctx: ActorContext): AsyncResult<{ refreshed: number }> {
    const allowed = requireServiceRole(ctx);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(JobInputSchema, input);
    if (!parsed.ok) return parsed;
    const refreshed = await this.deps.directory.refreshStale(
      parsed.value.limit ?? DEFAULT_REFRESH_BATCH,
    );
    if (!refreshed.ok) return refreshed;
    return ok({ refreshed: refreshed.value });
  }
}
