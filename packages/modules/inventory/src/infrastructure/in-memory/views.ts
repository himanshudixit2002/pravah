import { decodeCursor, encodeCursor, type Page, type PageRequest } from '@pravah/kernel';
import { effectiveReorderLevel, type LowStockAlert } from '../../domain/low-stock';
import {
  type LowStockAlertView,
  type StockLevelView,
  type VariantFacts,
} from '../../domain/read-models';
import { availableOf, type StockPosition } from '../../domain/stock-level';
import { type LocationId } from '../../domain/types';

export function levelView(position: StockPosition, facts: VariantFacts): StockLevelView {
  const level = effectiveReorderLevel(position.reorderLevel, facts.reorderLevel);
  const onHand = position.valuation.onHand;
  return {
    organizationId: position.organizationId,
    variantId: position.variantId,
    productId: position.productId,
    locationId: position.locationId,
    productName: facts.productName,
    variantName: facts.variantName,
    sku: facts.sku,
    barcode: facts.barcode,
    unit: position.unit,
    currency: position.currency,
    onHand,
    reserved: position.reserved,
    available: availableOf(position),
    incoming: position.incoming,
    value: position.valuation.value,
    averageCost: position.valuation.averageCost,
    reorderLevel: level,
    reorderLevelOverride: position.reorderLevel,
    isLow: level !== null && onHand <= level,
    updatedAt: position.updatedAt,
  };
}

export function alertView(
  alert: LowStockAlert,
  facts: VariantFacts,
  position: StockPosition | undefined,
): LowStockAlertView {
  return {
    ...alert,
    productName: facts.productName,
    variantName: facts.variantName,
    sku: facts.sku,
    onHand: position?.valuation.onHand ?? 0n,
    reorderLevel: effectiveReorderLevel(position?.reorderLevel ?? null, facts.reorderLevel),
  };
}

export function inScope(
  branchIds: readonly LocationId[] | null,
  locationId: LocationId | null,
): boolean {
  return branchIds === null || locationId === null || branchIds.includes(locationId);
}

/**
 * Keyset pagination over an already sorted list: `keyOf` gives each item's sort key (ending in a
 * unique tiebreaker), the cursor is the key of the last item of the previous page.
 */
export function keysetPage<T>(
  sorted: readonly T[],
  page: PageRequest,
  keyOf: (item: T) => readonly string[],
): Page<T> {
  const after = page.cursor === undefined ? null : decodeCursor<string[]>(page.cursor);
  const start =
    after === null || !Array.isArray(after)
      ? 0
      : sorted.findIndex((item) => compareKeys(keyOf(item), after) > 0);
  const rest = start < 0 ? [] : sorted.slice(start);
  const items = rest.slice(0, page.limit);
  const last = items[items.length - 1];
  return {
    items,
    nextCursor: rest.length > page.limit && last !== undefined ? encodeCursor(keyOf(last)) : null,
  };
}

export function compareKeys(a: readonly string[], b: readonly string[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i] ?? '';
    const y = b[i] ?? '';
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
