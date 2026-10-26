import { type OrganizationId } from '@pravah/kernel';

/** A stock line: one product (or variant) at one location (a branch). */
export interface StockItemKey {
  readonly organizationId: OrganizationId;
  readonly locationId: string;
  readonly productId: string;
  readonly variantId: string | null;
}

export function stockItemKey(item: StockItemKey): string {
  return `${item.organizationId}|${item.locationId}|${item.productId}|${item.variantId ?? ''}`;
}

/** `StockLow`: inventory's own reading of the stock when it crossed the reorder level. */
export interface StockSnapshot {
  readonly item: StockItemKey;
  readonly onHandScaled: bigint;
  readonly reorderScaled: bigint;
  readonly unit: string;
  readonly at: Date;
}

/** `StockAdjusted` and `GoodsReceived` lines: signed quantity changes after a snapshot. */
export interface StockDelta {
  readonly item: StockItemKey;
  readonly deltaScaled: bigint;
  readonly unit: string;
  readonly at: Date;
}

export type StockChange =
  | { readonly kind: 'snapshot'; readonly snapshot: StockSnapshot }
  | { readonly kind: 'deltas'; readonly deltas: readonly StockDelta[] };

/**
 * One row of the low-stock list. `adjustmentScaled` sums the deltas that happened after the
 * snapshot, so the estimate is the same whichever arrived first. Sales after the alert do not
 * re-alert (inventory emits `StockLow` once until replenished) and carry no location, so the
 * estimate can only rise: it is a dashboard hint, the inventory report is authoritative.
 */
export interface LowStockState {
  readonly item: StockItemKey;
  readonly onHandScaled: bigint;
  readonly reorderScaled: bigint;
  readonly unit: string;
  readonly alertedAt: Date;
  readonly adjustmentScaled: bigint;
}

export function estimatedOnHand(state: LowStockState): bigint {
  return state.onHandScaled + state.adjustmentScaled;
}

/** Still at or under the reorder level. */
export function isLow(state: LowStockState): boolean {
  return estimatedOnHand(state) <= state.reorderScaled;
}

export function isStockOut(state: LowStockState): boolean {
  return estimatedOnHand(state) <= 0n;
}

/** A newer snapshot replaces the row; an older one (late delivery) is ignored. */
export function snapshotSupersedes(state: LowStockState | null, snapshot: StockSnapshot): boolean {
  return state === null || snapshot.at.getTime() > state.alertedAt.getTime();
}

/** Only changes after the snapshot move the estimate: earlier ones are already inside it. */
export function deltaApplies(state: LowStockState, delta: StockDelta): boolean {
  return delta.at.getTime() > state.alertedAt.getTime();
}

/** The row for a snapshot, given every delta known for the item. */
export function stateFromSnapshot(
  snapshot: StockSnapshot,
  knownDeltas: readonly StockDelta[],
): LowStockState {
  const base: LowStockState = {
    item: snapshot.item,
    onHandScaled: snapshot.onHandScaled,
    reorderScaled: snapshot.reorderScaled,
    unit: snapshot.unit,
    alertedAt: snapshot.at,
    adjustmentScaled: 0n,
  };
  const adjustment = knownDeltas
    .filter((delta) => deltaApplies(base, delta))
    .reduce((sum, delta) => sum + delta.deltaScaled, 0n);
  return { ...base, adjustmentScaled: adjustment };
}
