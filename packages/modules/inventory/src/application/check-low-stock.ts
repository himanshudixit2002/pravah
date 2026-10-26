import { type ActorContext, type AsyncResult, ok, systemClock, type Clock } from '@pravah/kernel';
import { type LowStockCheckResultDto } from '../contracts/dtos';
import { PERMISSIONS, requireAny } from './access';
import { type InventoryDeps } from './deps';
import { metaFromContext } from './meta';
import { checkLowStock } from './stock-service';

/**
 * The low-stock job: opens an alert (one `StockLow`) for every position at or below its reorder
 * level that has none, and clears alerts of replenished positions. Issues and adjustments already
 * check their own positions; the job catches reorder levels changed in the catalog.
 */
export class CheckLowStockUseCase {
  constructor(private readonly deps: Pick<InventoryDeps, 'stock' | 'publisher' | 'ids'>) {}

  /** A member runs it for their organization (`inventory.adjust`). */
  async execute(
    _input: Record<string, never>,
    ctx: ActorContext,
  ): AsyncResult<LowStockCheckResultDto> {
    const orgId = requireAny(ctx, [PERMISSIONS.adjust]);
    if (!orgId.ok) return orgId;
    const outcome = await checkLowStock(this.deps, orgId.value, metaFromContext(ctx));
    return outcome.ok
      ? ok({ opened: outcome.value.opened.length, cleared: outcome.value.cleared })
      : outcome;
  }

  /** The scheduled run (worker, service role): every organization. */
  async runScheduled(
    correlationId: string,
    clock: Clock = systemClock,
  ): AsyncResult<LowStockCheckResultDto> {
    const outcome = await checkLowStock(this.deps, null, {
      actorId: null,
      correlationId,
      causationId: null,
      now: clock.now(),
    });
    return outcome.ok
      ? ok({ opened: outcome.value.opened.length, cleared: outcome.value.cleared })
      : outcome;
  }
}
