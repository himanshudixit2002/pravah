import { type CurrencyCode, type OrganizationId, type UnitCode, type UserId } from '@pravah/kernel';
import {
  type BatchId,
  type LocationId,
  type MovementId,
  type MovementType,
  type ProductId,
  type StockReference,
  type VariantId,
} from './types';

/**
 * One line of the immutable stock ledger. Every change of on-hand stock is exactly one movement
 * per (variant, location, batch); nothing ever updates or deletes one.
 */
export interface StockMovement {
  readonly id: MovementId;
  readonly organizationId: OrganizationId;
  readonly locationId: LocationId;
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly type: MovementType;
  /** Signed scaled quantity: positive into stock, negative out of it. */
  readonly quantity: bigint;
  readonly unit: UnitCode;
  readonly unitCost: bigint;
  /** Cost of the moved units, never negative; the direction is the sign of `quantity`. */
  readonly totalCost: bigint;
  readonly currency: CurrencyCode;
  readonly reason: string | null;
  /** The operation's own key (invoice, receipt, adjustment...): idempotency is per reference. */
  readonly reference: StockReference | null;
  /** What the movement belongs to: the issue a return reverses, the transfer of a receipt. */
  readonly related: StockReference | null;
  readonly batchId: BatchId | null;
  readonly serialNumbers: readonly string[];
  readonly occurredAt: Date;
  readonly createdBy: UserId | null;
}

/** Types that always take stock out; `adjustment` may go either way. */
export const OUTBOUND_TYPES: readonly MovementType[] = ['sale', 'prize', 'transfer_out', 'damage'];
export const INBOUND_TYPES: readonly MovementType[] = [
  'opening',
  'purchase',
  'transfer_in',
  'return',
];

export function isOutbound(movement: Pick<StockMovement, 'quantity'>): boolean {
  return movement.quantity < 0n;
}

/** Change of stock value the movement caused. */
export function valueDelta(movement: Pick<StockMovement, 'quantity' | 'totalCost'>): bigint {
  return movement.quantity < 0n ? -movement.totalCost : movement.totalCost;
}

/** True when the sign of the quantity is legal for the type. */
export function signFits(type: MovementType, quantity: bigint): boolean {
  if (quantity === 0n) return false;
  if (OUTBOUND_TYPES.includes(type)) return quantity < 0n;
  if (INBOUND_TYPES.includes(type)) return quantity > 0n;
  return true;
}
