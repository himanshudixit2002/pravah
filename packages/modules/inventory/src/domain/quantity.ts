import { CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { InventoryErrors } from './errors';
import { INVENTORY_LIMITS } from './types';

/** A moved quantity: strictly positive, at most the module cap (scaled, three decimals). */
export function validateQuantity(quantityScaled: bigint): Result<bigint> {
  if (quantityScaled <= 0n || quantityScaled > INVENTORY_LIMITS.maxQuantityScaled) {
    return err(InventoryErrors.InvalidQuantity({ quantity: quantityScaled.toString() }));
  }
  return ok(quantityScaled);
}

/** A counted quantity (stock take) may be zero but never negative. */
export function validateCount(countedScaled: bigint): Result<bigint> {
  if (countedScaled < 0n || countedScaled > INVENTORY_LIMITS.maxQuantityScaled) {
    return err(InventoryErrors.InvalidQuantity({ counted: countedScaled.toString() }));
  }
  return ok(countedScaled);
}

/** A signed adjustment delta: non-zero, within the cap either way. */
export function validateDelta(deltaScaled: bigint): Result<bigint> {
  const magnitude = deltaScaled < 0n ? -deltaScaled : deltaScaled;
  if (deltaScaled === 0n || magnitude > INVENTORY_LIMITS.maxQuantityScaled) {
    return err(InventoryErrors.InvalidQuantity({ delta: deltaScaled.toString() }));
  }
  return ok(deltaScaled);
}

export function validateUnitCost(unitCostMinor: bigint): Result<bigint> {
  if (unitCostMinor < 0n || unitCostMinor > INVENTORY_LIMITS.maxUnitCostMinor) {
    return err(
      CommonErrors.ValidationFailed({ field: 'unitCost', value: unitCostMinor.toString() }),
    );
  }
  return ok(unitCostMinor);
}

/** Adjustments must say why (1-500 characters after trimming). */
export function validateReason(reason: string | null | undefined): Result<string> {
  const trimmed = reason?.trim() ?? '';
  if (trimmed.length === 0) return err(InventoryErrors.ReasonRequired());
  if (trimmed.length > INVENTORY_LIMITS.maxReasonLength) {
    return err(
      CommonErrors.ValidationFailed({ field: 'reason', max: INVENTORY_LIMITS.maxReasonLength }),
    );
  }
  return ok(trimmed);
}

export function validateLineCount(count: number): Result<void> {
  return count > 0 && count <= INVENTORY_LIMITS.maxLines
    ? ok()
    : err(CommonErrors.ValidationFailed({ field: 'lines', count, max: INVENTORY_LIMITS.maxLines }));
}
