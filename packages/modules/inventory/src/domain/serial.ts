import { CommonErrors, err, ok, type OrganizationId, type Result } from '@pravah/kernel';
import { InventoryErrors } from './errors';
import { isWholeUnits, QUANTITY_FACTOR } from './scaled';
import {
  INVENTORY_LIMITS,
  type BatchId,
  type LocationId,
  type MovementId,
  type SerialId,
  type SerialStatus,
  type VariantId,
} from './types';

/** One serialised unit; the serial is unique per organization. */
export interface SerialRecord {
  readonly id: SerialId;
  readonly organizationId: OrganizationId;
  readonly variantId: VariantId;
  readonly serial: string;
  readonly status: SerialStatus;
  /** Where the unit is; null while sold, in transit or written off. */
  readonly locationId: LocationId | null;
  readonly batchId: BatchId | null;
  /** The last movement that changed the unit. */
  readonly movementId: MovementId | null;
  readonly updatedAt: Date;
}

export type SerialAction = 'issue' | 'return' | 'dispatch' | 'receive' | 'write_off';

interface SerialRule {
  readonly from: readonly SerialStatus[];
  readonly to: SerialStatus;
  /** The unit must currently be at the operation's location. */
  readonly atLocation: boolean;
  /** Where the unit ends up: the operation's location or nowhere. */
  readonly keepsLocation: boolean;
}

/** Explicit status machine: which operation may move a unit from which status, and where to. */
export const SERIAL_RULES: Readonly<Record<SerialAction, SerialRule>> = {
  issue: { from: ['in_stock', 'returned'], to: 'sold', atLocation: true, keepsLocation: false },
  return: { from: ['sold'], to: 'returned', atLocation: false, keepsLocation: true },
  dispatch: {
    from: ['in_stock', 'returned'],
    to: 'transferred',
    atLocation: true,
    keepsLocation: false,
  },
  receive: { from: ['transferred'], to: 'in_stock', atLocation: false, keepsLocation: true },
  write_off: {
    from: ['in_stock', 'returned'],
    to: 'written_off',
    atLocation: true,
    keepsLocation: false,
  },
};

export function canApplySerial(status: SerialStatus, action: SerialAction): boolean {
  return SERIAL_RULES[action].from.includes(status);
}

/**
 * Serial numbers are optional on every line; when given there must be exactly one per unit (so
 * the quantity must be whole), each 1-100 characters and unique within the line.
 */
export function normalizeSerials(serials: readonly string[], quantity: bigint): Result<string[]> {
  if (serials.length === 0) return ok([]);
  const trimmed = serials.map((s) => s.trim());
  if (trimmed.some((s) => s.length === 0 || s.length > INVENTORY_LIMITS.maxSerialLength)) {
    return err(CommonErrors.ValidationFailed({ field: 'serialNumbers' }));
  }
  if (new Set(trimmed).size !== trimmed.length) {
    return err(CommonErrors.ValidationFailed({ field: 'serialNumbers', reason: 'duplicate' }));
  }
  if (!isWholeUnits(quantity) || BigInt(trimmed.length) * QUANTITY_FACTOR !== quantity) {
    return err(
      InventoryErrors.SerialCountMismatch({
        serials: trimmed.length,
        quantity: quantity.toString(),
      }),
    );
  }
  return ok(trimmed);
}

export interface SerialChange {
  readonly variantId: VariantId;
  readonly locationId: LocationId;
  readonly movementId: MovementId | null;
  readonly at: Date;
}

/** Moves one unit through the status machine, checking variant, status and location. */
export function applySerialAction(
  record: SerialRecord,
  action: SerialAction,
  change: SerialChange,
): Result<SerialRecord> {
  const rule = SERIAL_RULES[action];
  if (
    record.variantId !== change.variantId ||
    !rule.from.includes(record.status) ||
    (rule.atLocation && record.locationId !== change.locationId)
  ) {
    return err(
      InventoryErrors.SerialUnavailable({ serial: record.serial, status: record.status, action }),
    );
  }
  return ok({
    ...record,
    status: rule.to,
    locationId: rule.keepsLocation ? change.locationId : null,
    movementId: change.movementId ?? record.movementId,
    updatedAt: change.at,
  });
}
