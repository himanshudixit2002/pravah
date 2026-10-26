import { err, ok, type Result } from '@pravah/kernel';
import { InventoryErrors } from './errors';
import { minOf, shareOf, sumOf } from './scaled';
import { type BatchId, type LocationId, type VariantId } from './types';

/** What one original issue took of a variant from one batch (or unbatched stock). */
export interface IssuedSlice {
  readonly batchId: BatchId | null;
  readonly locationId: LocationId;
  readonly quantity: bigint;
  readonly cost: bigint;
}

/** What earlier returns against the same issue already brought back from that batch. */
export interface ReturnedSlice {
  readonly batchId: BatchId | null;
  readonly quantity: bigint;
  readonly cost: bigint;
}

export interface ReturnSlice {
  readonly batchId: BatchId | null;
  /** Where the issue took it from; the return goes there unless the caller names a location. */
  readonly locationId: LocationId;
  readonly quantity: bigint;
  readonly cost: bigint;
}

const batchKey = (batchId: BatchId | null) => batchId ?? '';

/** Unbatched last, batches by id: the same deterministic order as the SQL function. */
function sliceOrder(a: { batchId: BatchId | null }, b: { batchId: BatchId | null }): number {
  if (a.batchId === b.batchId) return 0;
  if (a.batchId === null) return 1;
  if (b.batchId === null) return -1;
  return a.batchId < b.batchId ? -1 : 1;
}

/** Issued minus returned, per batch, with the cost still to come back. */
export function returnableSlices(
  issued: readonly IssuedSlice[],
  returned: readonly ReturnedSlice[],
): ReturnSlice[] {
  const back = new Map<string, { quantity: bigint; cost: bigint }>();
  for (const r of returned) {
    const key = batchKey(r.batchId);
    const prior = back.get(key) ?? { quantity: 0n, cost: 0n };
    back.set(key, { quantity: prior.quantity + r.quantity, cost: prior.cost + r.cost });
  }
  const merged = new Map<string, ReturnSlice>();
  for (const slice of issued) {
    const key = batchKey(slice.batchId);
    const prior = merged.get(key);
    merged.set(key, {
      batchId: slice.batchId,
      locationId: slice.locationId,
      quantity: (prior?.quantity ?? 0n) + slice.quantity,
      cost: (prior?.cost ?? 0n) + slice.cost,
    });
  }
  return [...merged.values()]
    .map((slice) => {
      const done = back.get(batchKey(slice.batchId)) ?? { quantity: 0n, cost: 0n };
      return { ...slice, quantity: slice.quantity - done.quantity, cost: slice.cost - done.cost };
    })
    .filter((slice) => slice.quantity > 0n)
    .sort(sliceOrder);
}

/**
 * Splits a return of `quantity` (null: everything still out) across the batches the issue took,
 * each at its original cost. Returned cost never exceeds what the issue cost, and a full return
 * brings back exactly that cost.
 */
export function planReturn(
  variantId: VariantId,
  issued: readonly IssuedSlice[],
  returned: readonly ReturnedSlice[],
  quantity: bigint | null,
): Result<ReturnSlice[]> {
  const open = returnableSlices(issued, returned);
  const outstanding = sumOf(open.map((s) => s.quantity));
  const wanted = quantity ?? outstanding;
  if (wanted > outstanding) {
    return err(
      InventoryErrors.ReturnExceedsIssue({
        variantId,
        returnable: outstanding.toString(),
        requested: wanted.toString(),
      }),
    );
  }
  const slices: ReturnSlice[] = [];
  let left = wanted;
  for (const slice of open) {
    if (left === 0n) break;
    const take = minOf(left, slice.quantity);
    slices.push({ ...slice, quantity: take, cost: shareOf(slice.cost, take, slice.quantity) });
    left -= take;
  }
  return ok(slices);
}
