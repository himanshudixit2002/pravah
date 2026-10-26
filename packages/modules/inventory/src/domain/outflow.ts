import { ok, type Result } from '@pravah/kernel';
import { allocate, type Allocation, type BatchBalance } from './fefo';
import { splitByQuantity, sumOf, unitCostOf } from './scaled';
import { checkAvailability, takeOut, type StockPosition } from './stock-level';
import { fallbackUnitCost, type ValuationPolicy } from './valuation';
import { type BatchId } from './types';

export interface OutflowRequest {
  readonly position: StockPosition;
  readonly quantity: bigint;
  readonly batchId: BatchId | null;
  readonly balances: readonly BatchBalance[];
  readonly today: string;
  readonly allowNegative: boolean;
  readonly policy: ValuationPolicy;
  readonly catalogCost: bigint | null;
  readonly at: Date;
  readonly picking?: 'fefo' | 'unbatched' | undefined;
}

export interface CostedAllocation extends Allocation {
  readonly cost: bigint;
}

export interface OutflowPlan {
  readonly position: StockPosition;
  readonly allocations: readonly CostedAllocation[];
  readonly cost: bigint;
  readonly unitCost: bigint;
  /** Batch balances after the outflow (only the touched batches). */
  readonly balances: readonly BatchBalance[];
}

/**
 * Everything one outflow of one variant at one location decides, in the order the SQL functions
 * decide it: the non-negative check, the physical pick (explicit batch or FEFO), then the cost
 * flow (FIFO or weighted average, independent of which batch left) split across the picks.
 */
export function planOutflow(request: OutflowRequest): Result<OutflowPlan> {
  const available = checkAvailability(request.position, request.quantity, request.allowNegative);
  if (!available.ok) return available;
  const batchTotal = sumOf(request.balances.map((b) => b.quantity));
  const picked = allocate({
    quantity: request.quantity,
    batchId: request.batchId,
    balances: request.balances,
    unbatched: request.position.valuation.onHand - batchTotal,
    today: request.today,
    allowNegative: request.allowNegative,
    picking: request.picking,
  });
  if (!picked.ok) return picked;
  const fallback = fallbackUnitCost(request.position.valuation, request.catalogCost);
  const taken = takeOut(request.position, request.quantity, request.policy, fallback, request.at);
  const costs = splitByQuantity(
    taken.cost,
    picked.value.map((a) => a.quantity),
  );
  const allocations = picked.value.map((a, i) => ({ ...a, cost: costs[i] ?? 0n }));
  const balances = request.balances
    .map((balance) => {
      const took = sumOf(
        picked.value.filter((a) => a.batchId === balance.batchId).map((a) => a.quantity),
      );
      return took === 0n ? null : { ...balance, quantity: balance.quantity - took };
    })
    .filter((b): b is BatchBalance => b !== null);
  return ok({
    position: taken.position,
    allocations,
    cost: taken.cost,
    unitCost: unitCostOf(taken.cost, request.quantity),
    balances,
  });
}
