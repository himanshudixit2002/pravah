import { Money, Quantity, type CurrencyCode, type UnitCode } from '@pravah/kernel';

/**
 * The bill being built at the counter (POS and quick invoice share it). Plain immutable data with
 * kernel `Money` and `Quantity` (integer paise and thousandths), so held carts serialise exactly
 * and every total is computed by `priceCart`, never stored.
 */

/** A percentage in basis points (0..10000) or a flat amount, like the sales module's `Discount`. */
export type CartDiscount =
  | { readonly kind: 'percent'; readonly basisPoints: number }
  | { readonly kind: 'flat'; readonly amount: Money };

/** What a line is made of: a catalog variant (snapshot) or a manually typed item. */
export interface CartItem {
  /** Null for a manual line. */
  readonly productId: string | null;
  readonly variantId: string | null;
  readonly name: string;
  readonly sku: string | null;
  readonly hsnSac: string | null;
  readonly unit: UnitCode;
  readonly unitPrice: Money;
  readonly taxRateBasisPoints: number;
  readonly cessBasisPoints: number;
  readonly priceIncludesTax: boolean;
}

export interface CartLine extends CartItem {
  /** Local id (stable while the line exists); the server assigns its own line ids. */
  readonly id: string;
  readonly quantity: Quantity;
  readonly discount: CartDiscount | null;
}

export type CodeKind = 'coupon' | 'voucher';

/**
 * ADR-0012 via sales: a code applied as a discount reduces the taxable value; a voucher accepted as
 * payment ("promotional expense") leaves the bill whole and counts as a tender.
 */
export type CodeTreatment = 'discount_allowed' | 'promotional_expense';

/** A coupon or voucher the rewards module validated (and reserved) for this bill. */
export interface AppliedCode {
  readonly code: string;
  readonly kind: CodeKind;
  readonly amount: Money;
  readonly treatment: CodeTreatment;
  readonly campaignName: string | null;
  /** Rewards' reservation, released when the bill is abandoned; null when nothing is held yet. */
  readonly reservationId: string | null;
}

export interface CartCustomer {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
}

export interface Cart {
  readonly currency: CurrencyCode;
  readonly lines: readonly CartLine[];
  readonly billDiscount: CartDiscount | null;
  readonly codes: readonly AppliedCode[];
  readonly customer: CartCustomer | null;
  readonly note: string;
}

/** The sales module's limit on lines per document. */
export const MAX_CART_LINES = 200;

export function emptyCart(currency: CurrencyCode = 'INR'): Cart {
  return { currency, lines: [], billDiscount: null, codes: [], customer: null, note: '' };
}

/**
 * Adds one unit of a catalog item, or one more of it when the same variant is already on the bill
 * without a line discount (a scanned barcode twice means two of it). Manual items always get their
 * own line. Returns the cart unchanged when the bill is full.
 */
export function addItem(cart: Cart, item: CartItem, lineId: string, quantity?: Quantity): Cart {
  const amount = quantity ?? Quantity.of(1, item.unit);
  const existing =
    item.variantId === null
      ? undefined
      : cart.lines.find((line) => line.variantId === item.variantId && line.discount === null);
  if (existing !== undefined) {
    return setQuantity(
      cart,
      existing.id,
      existing.quantity.add(Quantity.fromScaled(amount.scaled, existing.unit)),
    );
  }
  if (cart.lines.length >= MAX_CART_LINES) return cart;
  return {
    ...cart,
    lines: [...cart.lines, { ...item, id: lineId, quantity: amount, discount: null }],
  };
}

/** Sets a line's quantity; zero or less removes the line. */
export function setQuantity(cart: Cart, lineId: string, quantity: Quantity): Cart {
  if (quantity.scaled <= 0n) return removeLine(cart, lineId);
  return mapLine(cart, lineId, (line) => ({
    ...line,
    quantity: Quantity.fromScaled(quantity.scaled, line.unit),
  }));
}

export function removeLine(cart: Cart, lineId: string): Cart {
  return { ...cart, lines: cart.lines.filter((line) => line.id !== lineId) };
}

export function setLineDiscount(cart: Cart, lineId: string, discount: CartDiscount | null): Cart {
  return mapLine(cart, lineId, (line) => ({ ...line, discount }));
}

export function setUnitPrice(cart: Cart, lineId: string, unitPrice: Money): Cart {
  return mapLine(cart, lineId, (line) => ({ ...line, unitPrice }));
}

export function setBillDiscount(cart: Cart, discount: CartDiscount | null): Cart {
  return { ...cart, billDiscount: discount };
}

/** Adds a validated code, replacing an earlier application of the same code. */
export function applyCode(cart: Cart, code: AppliedCode): Cart {
  const others = cart.codes.filter((applied) => !sameCode(applied.code, code.code));
  return { ...cart, codes: [...others, code] };
}

export function removeCode(cart: Cart, code: string): Cart {
  return { ...cart, codes: cart.codes.filter((applied) => !sameCode(applied.code, code)) };
}

export function setCustomer(cart: Cart, customer: CartCustomer | null): Cart {
  return { ...cart, customer };
}

export function setNote(cart: Cart, note: string): Cart {
  return { ...cart, note };
}

/** Codes are case-insensitive and printed with spaces or dashes; compare their canonical form. */
export function normalizeCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase();
}

function sameCode(left: string, right: string): boolean {
  return normalizeCode(left) === normalizeCode(right);
}

function mapLine(cart: Cart, lineId: string, update: (line: CartLine) => CartLine): Cart {
  return { ...cart, lines: cart.lines.map((line) => (line.id === lineId ? update(line) : line)) };
}

/** Items on the bill counted the way a cashier says them: whole units per line, fractions as one. */
export function itemCount(cart: Cart): number {
  return cart.lines.reduce((count, line) => {
    const whole = line.quantity.scaled % 1000n === 0n;
    return count + (whole ? Number(line.quantity.scaled / 1000n) : 1);
  }, 0);
}

/** Zero in the cart's currency, for totals of an empty bill. */
export function zeroOf(cart: Cart): Money {
  return Money.zero(cart.currency);
}
