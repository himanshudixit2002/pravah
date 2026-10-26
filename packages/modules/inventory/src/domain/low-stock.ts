import { type OrganizationId, type UnitCode } from '@pravah/kernel';
import { type LocationId, type LowStockAlertId, type ProductId, type VariantId } from './types';

/**
 * An open alert means `StockLow` was emitted for the position and must not be emitted again until
 * stock rises above the reorder level (the alert is then cleared). This is the dedupe the
 * `low_stock_alerts` table holds: at most one open alert per variant and location.
 */
export interface LowStockAlert {
  readonly id: LowStockAlertId;
  readonly organizationId: OrganizationId;
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly locationId: LocationId;
  readonly unit: UnitCode;
  readonly onHandAtAlert: bigint;
  readonly reorderLevelAtAlert: bigint;
  readonly alertedAt: Date;
  readonly clearedAt: Date | null;
}

/** The location override wins; otherwise the catalog's reorder level for the variant. */
export function effectiveReorderLevel(
  locationOverride: bigint | null,
  catalogDefault: bigint | null,
): bigint | null {
  return locationOverride ?? catalogDefault;
}

export type LowStockDecision = 'open' | 'clear' | 'none';

/**
 * Low means on hand at or below the reorder level. A position without a reorder level never
 * alerts (and clears an alert left over from an earlier level).
 */
export function decideLowStock(
  onHand: bigint,
  reorderLevel: bigint | null,
  alertOpen: boolean,
): LowStockDecision {
  const low = reorderLevel !== null && onHand <= reorderLevel;
  if (low) return alertOpen ? 'none' : 'open';
  return alertOpen ? 'clear' : 'none';
}
