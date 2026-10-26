import {
  err,
  ok,
  type CurrencyCode,
  type OrganizationId,
  type Result,
  type UnitCode,
} from '@pravah/kernel';
import { InventoryErrors } from './errors';
import { maxOf } from './scaled';
import { type LocationId, type ProductId, type VariantId } from './types';
import {
  EMPTY_VALUATION,
  type InflowInput,
  type InflowResult,
  type OutflowResult,
  type ValuationPolicy,
  type ValuationState,
} from './valuation';

/**
 * Stock of one variant at one location (`stock_levels` row plus its FIFO layers). Quantities are
 * scaled bigints (x 1000) in `unit`; money is minor units in `currency`.
 */
export interface StockPosition {
  readonly organizationId: OrganizationId;
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly locationId: LocationId;
  readonly unit: UnitCode;
  readonly currency: CurrencyCode;
  /** On hand lives in the valuation so the cost side can never drift from the quantity. */
  readonly valuation: ValuationState;
  readonly reserved: bigint;
  /** Dispatched to this location by transfers and not yet received. */
  readonly incoming: bigint;
  /** Location override of the catalog's reorder level; null falls back to the catalog's. */
  readonly reorderLevel: bigint | null;
  readonly updatedAt: Date;
}

/** The brief's name for a position: on hand, reserved and available of one variant at one location. */
export type StockLevel = StockPosition;

export interface NewPositionInput {
  readonly organizationId: OrganizationId;
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly locationId: LocationId;
  readonly unit: UnitCode;
  readonly currency: CurrencyCode;
  readonly at: Date;
}

export function newPosition(input: NewPositionInput): StockPosition {
  const { at, ...rest } = input;
  return {
    ...rest,
    valuation: EMPTY_VALUATION,
    reserved: 0n,
    incoming: 0n,
    reorderLevel: null,
    updatedAt: at,
  };
}

export function onHandOf(position: StockPosition): bigint {
  return position.valuation.onHand;
}

/** What can still be promised: on hand less what is reserved. */
export function availableOf(position: StockPosition): bigint {
  return position.valuation.onHand - position.reserved;
}

/**
 * The non-negative policy: when negative stock is not allowed, on hand less what others reserved
 * must cover the quantity. Callers consume their own reservation first (an order's issue).
 */
export function checkAvailability(
  position: StockPosition,
  quantity: bigint,
  allowNegative: boolean,
): Result<void> {
  if (allowNegative) return ok();
  const available = availableOf(position);
  if (available >= quantity) return ok();
  return err(
    InventoryErrors.InsufficientStock({
      variantId: position.variantId,
      locationId: position.locationId,
      available: maxOf(available, 0n).toString(),
      requested: quantity.toString(),
    }),
  );
}

export interface TakeOutResult extends Omit<OutflowResult, 'state'> {
  readonly position: StockPosition;
}

/** Removes units at their cost under `policy`. The availability check happens before this. */
export function takeOut(
  position: StockPosition,
  quantity: bigint,
  policy: ValuationPolicy,
  fallbackUnitCost: bigint,
  at: Date,
): TakeOutResult {
  const { state, ...rest } = policy.outflow(position.valuation, quantity, fallbackUnitCost);
  return { ...rest, position: { ...position, valuation: state, updatedAt: at } };
}

export interface PutInResult extends Omit<InflowResult, 'state'> {
  readonly position: StockPosition;
}

export function putIn(
  position: StockPosition,
  input: InflowInput,
  policy: ValuationPolicy,
  at: Date,
): PutInResult {
  const { state, ...rest } = policy.inflow(position.valuation, input);
  return { ...rest, position: { ...position, valuation: state, updatedAt: at } };
}

export function reserve(
  position: StockPosition,
  quantity: bigint,
  allowNegative: boolean,
  at: Date,
): Result<StockPosition> {
  const available = checkAvailability(position, quantity, allowNegative);
  if (!available.ok) return available;
  return ok({ ...position, reserved: position.reserved + quantity, updatedAt: at });
}

/** Never below zero: a release after a partial consumption only frees what is still held. */
export function unreserve(position: StockPosition, quantity: bigint, at: Date): StockPosition {
  return { ...position, reserved: maxOf(position.reserved - quantity, 0n), updatedAt: at };
}

export function addIncoming(position: StockPosition, quantity: bigint, at: Date): StockPosition {
  return { ...position, incoming: maxOf(position.incoming + quantity, 0n), updatedAt: at };
}
