import {
  Quantity,
  err,
  ok,
  type BranchId,
  type DomainError,
  type Money,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { createDeliveryAddress, type DeliveryAddress, type DeliveryAddressInput } from './address';
import { checkSlot, type DeliverySlot } from './delivery-slot';
import { OrderErrors } from './errors';
import {
  computeTotals,
  deliveryFeeFor,
  itemsTotal,
  priceChanges,
  priceLine,
  type LineSnapshot,
  type OrderTotals,
  type PricedLine,
} from './pricing';
import { type ServiceAreaVerdict } from './service-area';
import { type OrderSettings } from './settings';
import { checkCheckout, type StorefrontOrdering } from './storefront';
import {
  ORDER_LIMITS,
  type FulfilmentChoice,
  type FulfilmentMethod,
  type PaymentMode,
  type VariantId,
} from './types';

export interface DraftLineRequest {
  readonly variantId: VariantId;
  /** Quantity × 1000 (three decimals), in the unit of the product. */
  readonly quantityScaled: bigint;
  /** The listed price the cart showed; `null` skips the price-change check (business tools). */
  readonly expectedUnitPrice: Money | null;
}

/** What a customer asks for at checkout, already parsed by the contracts. */
export interface CheckoutRequest {
  readonly organizationId: OrganizationId;
  readonly userId: UserId;
  readonly branchId: BranchId | null;
  readonly choice: FulfilmentChoice;
  readonly paymentMode: PaymentMode;
  readonly address: DeliveryAddressInput | null;
  readonly slot: DeliverySlot | null;
  readonly notes: string | null;
  readonly customerName: string;
  readonly lines: readonly DraftLineRequest[];
  readonly idempotencyKey: string;
}

/** A sellable item as the storefront offers it right now. */
export interface CatalogItem {
  readonly snapshot: LineSnapshot;
  /** Active, published to the marketplace, and the variant is not retired. */
  readonly available: boolean;
  /** Stock is tracked for this variant (services and untracked goods never run out). */
  readonly tracked: boolean;
}

export interface DraftContext {
  readonly storefront: StorefrontOrdering;
  readonly settings: OrderSettings;
  /** By variant id; absent ids are unknown to the catalog. */
  readonly items: ReadonlyMap<string, CatalogItem>;
  /** By variant id, for tracked variants: false when nothing is available to sell. */
  readonly inStock: ReadonlyMap<string, boolean>;
  /** The `ServiceAreaChecker` verdict for the delivery address (`null` for pickups). */
  readonly serviceArea: ServiceAreaVerdict | null;
  readonly now: Date;
}

/** A checked, priced order waiting for its number and customer (the repository assigns both). */
export interface OrderDraft {
  readonly organizationId: OrganizationId;
  readonly userId: UserId;
  readonly branchId: BranchId | null;
  readonly method: FulfilmentMethod;
  readonly paymentMode: PaymentMode;
  readonly deliveryAddress: DeliveryAddress | null;
  readonly deliverySlot: DeliverySlot | null;
  readonly lines: readonly PricedLine[];
  readonly totals: OrderTotals;
  readonly currency: string;
  readonly notes: string | null;
  readonly returnWindowDays: number;
  readonly customerName: string;
  readonly idempotencyKey: string;
}

function checkLines(lines: readonly DraftLineRequest[]): Result<void, DomainError> {
  if (lines.length === 0) return err(OrderErrors.EmptyCart());
  if (lines.length > ORDER_LIMITS.maxLines) return err(OrderErrors.TooManyLines());
  const seen = new Set<string>();
  for (const line of lines) {
    if (seen.has(line.variantId)) {
      return err(OrderErrors.DuplicateLine({ variantId: line.variantId }));
    }
    seen.add(line.variantId);
    if (line.quantityScaled <= 0n || line.quantityScaled > ORDER_LIMITS.maxQuantityScaled) {
      return err(OrderErrors.InvalidQuantity({ variantId: line.variantId }));
    }
  }
  return ok();
}

function checkAddress(
  request: CheckoutRequest,
  context: DraftContext,
): Result<DeliveryAddress | null, DomainError> {
  if (request.choice === 'pickup') return ok(null);
  if (request.address === null) return err(OrderErrors.AddressRequired());
  const address = createDeliveryAddress(request.address);
  if (!address.ok) return address;
  const verdict = context.serviceArea;
  if (!verdict?.served) {
    return err(
      OrderErrors.OutsideServiceArea({
        reason: verdict?.served === false ? verdict.reason : 'not_checked',
        pincode: address.value.pincode,
      }),
    );
  }
  return ok(address.value);
}

function checkSlotChoice(
  request: CheckoutRequest,
  context: DraftContext,
): Result<DeliverySlot | null, DomainError> {
  const settings = context.settings.slots;
  if (request.slot === null) {
    return settings.enabled && settings.required ? err(OrderErrors.SlotRequired()) : ok(null);
  }
  return checkSlot(settings, request.slot, context.now, context.storefront.timezone);
}

function snapshotsFor(
  request: CheckoutRequest,
  context: DraftContext,
): Result<Map<string, LineSnapshot>, DomainError> {
  const unavailable = request.lines
    .filter((l) => context.items.get(l.variantId)?.available !== true)
    .map((l) => l.variantId);
  if (unavailable.length > 0) {
    return err(OrderErrors.ProductUnavailable({ variantIds: unavailable }));
  }
  const snapshots = new Map<string, LineSnapshot>();
  for (const line of request.lines) {
    const item = context.items.get(line.variantId);
    if (item === undefined) continue;
    if (item.snapshot.sellingPrice.currency.code !== context.storefront.currency) {
      return err(OrderErrors.CurrencyMismatch({ variantId: line.variantId }));
    }
    snapshots.set(line.variantId, item.snapshot);
  }
  return ok(snapshots);
}

/**
 * Every checkout rule in one place: storefront modes, address and service area, slot, catalog
 * availability, listed prices, stock and the minimum order. `orders_place` re-checks the same rules
 * in SQL with the catalog's current rows, so a client can never set its own prices.
 */
export function buildOrderDraft(
  request: CheckoutRequest,
  context: DraftContext,
): Result<OrderDraft, DomainError> {
  const lines = checkLines(request.lines);
  if (!lines.ok) return lines;
  const checkout = checkCheckout(context.storefront, request.choice, request.paymentMode);
  if (!checkout.ok) return checkout;
  const address = checkAddress(request, context);
  if (!address.ok) return address;
  const slot = checkSlotChoice(request, context);
  if (!slot.ok) return slot;
  const snapshots = snapshotsFor(request, context);
  if (!snapshots.ok) return snapshots;
  const changed = priceChanges(request.lines, snapshots.value);
  if (changed.length > 0) {
    return err(
      OrderErrors.PriceChanged({
        lines: changed.map((c) => ({
          variantId: c.variantId,
          expected: c.expected.toJSON(),
          current: c.current.toJSON(),
        })),
      }),
    );
  }
  const outOfStock = request.lines
    .filter((l) => context.items.get(l.variantId)?.tracked === true)
    .filter((l) => context.inStock.get(l.variantId) !== true)
    .map((l) => l.variantId);
  if (outOfStock.length > 0) return err(OrderErrors.OutOfStock({ variantIds: outOfStock }));

  const currency = context.storefront.currency;
  const priced = request.lines.flatMap((l) => {
    const snapshot = snapshots.value.get(l.variantId);
    return snapshot === undefined
      ? []
      : [priceLine(snapshot, Quantity.fromScaled(l.quantityScaled, snapshot.unit))];
  });
  const items = itemsTotal(priced, currency);
  const isDelivery = request.choice === 'delivery';
  if (isDelivery && items.lessThan(context.storefront.charges.minimumOrder)) {
    return err(
      OrderErrors.BelowMinimum({ minimum: context.storefront.charges.minimumOrder.toJSON() }),
    );
  }
  const fee = deliveryFeeFor(isDelivery, items, context.storefront.charges);
  return ok({
    organizationId: request.organizationId,
    userId: request.userId,
    branchId: request.branchId,
    method: isDelivery ? context.settings.defaultDeliveryMethod : 'pickup',
    paymentMode: request.paymentMode,
    deliveryAddress: address.value,
    deliverySlot: slot.value,
    lines: priced,
    totals: computeTotals(priced, fee, currency),
    currency,
    notes: request.notes,
    returnWindowDays: context.settings.returnWindowDays,
    customerName: request.customerName,
    idempotencyKey: request.idempotencyKey,
  });
}
