import { err, ok, type Result } from '@pravah/kernel';
import { isExpired } from './batch';
import { InventoryErrors } from './errors';
import { maxOf, minOf } from './scaled';
import { type BatchId } from './types';

/** Stock of one batch at one location. */
export interface BatchBalance {
  readonly batchId: BatchId;
  readonly batchNumber: string;
  readonly expiryDate: string | null;
  readonly quantity: bigint;
}

/** Which physical units leave: a batch, or unbatched stock (`batchId` null). */
export interface Allocation {
  readonly batchId: BatchId | null;
  readonly quantity: bigint;
}

export interface AllocationRequest {
  readonly quantity: bigint;
  /** An explicit batch; when null, batches are picked first-expired-first-out. */
  readonly batchId: BatchId | null;
  /** Every batch of the variant at the location (zero balances included). */
  readonly balances: readonly BatchBalance[];
  /** On hand minus the batch balances; negative once negative stock was allowed. */
  readonly unbatched: bigint;
  readonly today: string;
  readonly allowNegative: boolean;
  /**
   * Without an explicit batch: `fefo` picks batches automatically (issues, adjustments);
   * `unbatched` takes unbatched stock only (transfer lines move one batch or none).
   */
  readonly picking?: 'fefo' | 'unbatched' | undefined;
}

/** Earliest expiry first, batches without expiry last, then by number and id for determinism. */
export function fefoOrder(a: BatchBalance, b: BatchBalance): number {
  if (a.expiryDate !== b.expiryDate) {
    if (a.expiryDate === null) return 1;
    if (b.expiryDate === null) return -1;
    return a.expiryDate < b.expiryDate ? -1 : 1;
  }
  if (a.batchNumber !== b.batchNumber) return a.batchNumber < b.batchNumber ? -1 : 1;
  return a.batchId < b.batchId ? -1 : a.batchId > b.batchId ? 1 : 0;
}

/**
 * Picks the units an outflow takes. An explicit batch must cover the whole quantity (a batch never
 * goes negative). Otherwise unexpired batches are drained in FEFO order and the rest comes from
 * unbatched stock, which may go negative only when the policy allows it. Expired batches are never
 * picked automatically: they leave through an explicit batch (write-off, return to vendor).
 */
export function allocate(request: AllocationRequest): Result<Allocation[]> {
  if (request.batchId !== null) {
    const balance = request.balances.find((b) => b.batchId === request.batchId);
    if (balance === undefined)
      return err(InventoryErrors.BatchNotFound({ batchId: request.batchId }));
    if (balance.quantity < request.quantity) {
      return err(
        InventoryErrors.BatchInsufficient({
          batchId: request.batchId,
          available: balance.quantity.toString(),
          requested: request.quantity.toString(),
        }),
      );
    }
    return ok([{ batchId: request.batchId, quantity: request.quantity }]);
  }
  const allocations: Allocation[] = [];
  let remaining = request.quantity;
  const eligible =
    request.picking === 'unbatched'
      ? []
      : request.balances
          .filter((b) => b.quantity > 0n && !isExpired(b.expiryDate, request.today))
          .sort(fefoOrder);
  for (const balance of eligible) {
    if (remaining === 0n) break;
    const take = minOf(remaining, balance.quantity);
    allocations.push({ batchId: balance.batchId, quantity: take });
    remaining -= take;
  }
  if (remaining > 0n) {
    if (!request.allowNegative && remaining > maxOf(request.unbatched, 0n)) {
      return err(
        InventoryErrors.InsufficientStock({
          requested: request.quantity.toString(),
          unallocated: remaining.toString(),
        }),
      );
    }
    allocations.push({ batchId: null, quantity: remaining });
  }
  return ok(allocations);
}
