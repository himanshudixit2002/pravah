import { Money, type Quantity, type UnitCode } from '@pravah/kernel';
import { type CategoryId, type ProductId, type VariantId } from './types';

/** A wholesale tier as the catalog stores it: from `minQuantity` whole units, `price` per unit. */
export interface PriceTier {
  readonly minQuantity: number;
  readonly price: Money;
}

/**
 * The product facts an order line freezes (the catalog's `ProductSnapshot` without the cost price,
 * which customers never see). Later catalog edits never rewrite an order.
 */
export interface LineSnapshot {
  readonly productId: ProductId;
  readonly variantId: VariantId;
  readonly name: string;
  readonly variantName: string | null;
  readonly sku: string | null;
  readonly hsnSac: string | null;
  readonly unit: UnitCode;
  readonly taxRateBasisPoints: number;
  readonly cessBasisPoints: number;
  readonly isTaxInclusive: boolean;
  readonly sellingPrice: Money;
  readonly mrp: Money | null;
  readonly wholesaleTiers: readonly PriceTier[];
  readonly categoryId: CategoryId | null;
  readonly categoryPath: string | null;
}

/**
 * One priced line. `unitPrice × quantity` is the gross; `discount` is the wholesale-tier saving;
 * `taxableAmount + taxAmount = total`. For tax-inclusive prices the tax is carved out of the net.
 */
export interface PricedLine {
  readonly snapshot: LineSnapshot;
  readonly quantity: Quantity;
  readonly unitPrice: Money;
  readonly discount: Money;
  readonly taxableAmount: Money;
  readonly taxAmount: Money;
  readonly total: Money;
}

export interface OrderTotals {
  /** Σ unit price × quantity (listed prices). */
  readonly subtotal: Money;
  readonly discount: Money;
  readonly tax: Money;
  readonly deliveryFee: Money;
  /** Σ line totals + delivery fee. */
  readonly total: Money;
}

const BP = 10_000n;

/** `price × quantity`, rounded half away from zero to the paisa (quantities carry 3 decimals). */
export function extend(price: Money, quantity: Quantity): Money {
  return price.multiplyRational(quantity.scaled, 1000n);
}

/** The cheapest applicable price: a tier whose minimum the quantity reaches, never above selling. */
export function effectiveUnitPrice(snapshot: LineSnapshot, quantity: Quantity): Money {
  let best = snapshot.sellingPrice;
  for (const tier of snapshot.wholesaleTiers) {
    const reached = quantity.scaled >= BigInt(tier.minQuantity) * 1000n;
    if (reached && tier.price.lessThan(best)) best = tier.price;
  }
  return best;
}

export function priceLine(snapshot: LineSnapshot, quantity: Quantity): PricedLine {
  const gross = extend(snapshot.sellingPrice, quantity);
  const net = extend(effectiveUnitPrice(snapshot, quantity), quantity);
  const rate = BigInt(snapshot.taxRateBasisPoints + snapshot.cessBasisPoints);
  const taxable = snapshot.isTaxInclusive ? net.multiplyRational(BP, BP + rate) : net;
  const tax = snapshot.isTaxInclusive ? net.subtract(taxable) : net.multiplyRational(rate, BP);
  return {
    snapshot,
    quantity,
    unitPrice: snapshot.sellingPrice,
    discount: gross.subtract(net),
    taxableAmount: taxable,
    taxAmount: tax,
    total: taxable.add(tax),
  };
}

/** What the storefront charges for delivery (from its delivery options). */
export interface DeliveryCharges {
  readonly deliveryFee: Money;
  readonly minimumOrder: Money;
  /** Orders at or above this item total ship free; `null` means never free. */
  readonly freeDeliveryAbove: Money | null;
}

export function itemsTotal(lines: readonly PricedLine[], currency: string): Money {
  return Money.sum(
    lines.map((l) => l.total),
    currency,
  );
}

/** Pickups pay no fee; deliveries pay it unless the item total reaches the free-delivery bar. */
export function deliveryFeeFor(isDelivery: boolean, items: Money, charges: DeliveryCharges): Money {
  if (!isDelivery) return Money.zero(items.currency);
  if (charges.freeDeliveryAbove !== null && items.greaterThanOrEqual(charges.freeDeliveryAbove)) {
    return Money.zero(items.currency);
  }
  return charges.deliveryFee;
}

export function computeTotals(
  lines: readonly PricedLine[],
  deliveryFee: Money,
  currency: string,
): OrderTotals {
  const sum = (pick: (l: PricedLine) => Money) => Money.sum(lines.map(pick), currency);
  const items = itemsTotal(lines, currency);
  return {
    subtotal: sum((l) => extend(l.unitPrice, l.quantity)),
    discount: sum((l) => l.discount),
    tax: sum((l) => l.taxAmount),
    deliveryFee,
    total: items.add(deliveryFee),
  };
}

/** A line whose listed price moved since the customer added it to the cart. */
export interface PriceChange {
  readonly variantId: VariantId;
  readonly expected: Money;
  readonly current: Money;
}

export function priceChanges(
  requested: readonly { readonly variantId: VariantId; readonly expectedUnitPrice: Money | null }[],
  snapshots: ReadonlyMap<string, LineSnapshot>,
): PriceChange[] {
  const out: PriceChange[] = [];
  for (const line of requested) {
    const snapshot = snapshots.get(line.variantId);
    if (snapshot === undefined || line.expectedUnitPrice === null) continue;
    if (!line.expectedUnitPrice.equals(snapshot.sellingPrice)) {
      out.push({
        variantId: line.variantId,
        expected: line.expectedUnitPrice,
        current: snapshot.sellingPrice,
      });
    }
  }
  return out;
}

/** Display name of a line: "Masala Chai" or "T-shirt (M / Red)". */
export function lineDisplayName(snapshot: Pick<LineSnapshot, 'name' | 'variantName'>): string {
  return snapshot.variantName === null
    ? snapshot.name
    : `${snapshot.name} (${snapshot.variantName})`;
}
