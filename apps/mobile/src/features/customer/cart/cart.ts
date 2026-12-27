import { Money, type MoneyJson } from '@pravah/kernel';
import { type OrderingMode } from '../data/marketplace';

/**
 * The storefront cart, one per business (an order goes to one business). Prices are the ones the
 * product page showed; checkout sends them as `expectedUnitPrice` and the server refuses the order
 * if one moved, so a stale cart can never charge a different amount.
 */
export interface CartLine {
  readonly variantId: string;
  readonly productId: string;
  readonly productSlug: string;
  readonly name: string;
  readonly variantName: string | null;
  readonly imageUrl: string | null;
  readonly unitPrice: MoneyJson;
  /** Whole units; the storefront sells by piece. */
  readonly quantity: number;
}

export interface BusinessCart {
  readonly organizationId: string;
  readonly businessSlug: string;
  readonly businessName: string;
  readonly orderingMode: OrderingMode;
  readonly lines: readonly CartLine[];
}

export interface CartState {
  readonly carts: readonly BusinessCart[];
}

export const EMPTY_CART: CartState = { carts: [] };
export const MAX_LINE_QUANTITY = 99;
/** orders-fulfillment's `ORDER_LIMITS.maxLines`. */
export const MAX_LINES_PER_ORDER = 100;

export type CartBusiness = Omit<BusinessCart, 'lines'>;

function clampQuantity(quantity: number): number {
  return Math.min(MAX_LINE_QUANTITY, Math.max(0, Math.trunc(quantity)));
}

function replaceCart(state: CartState, cart: BusinessCart): CartState {
  const others = state.carts.filter((existing) => existing.organizationId !== cart.organizationId);
  return { carts: cart.lines.length === 0 ? others : [...others, cart] };
}

/** Adds units of a variant (merging with the same variant); the business details are refreshed. */
export function addToCart(
  state: CartState,
  business: CartBusiness,
  line: Omit<CartLine, 'quantity'>,
  quantity: number,
): CartState {
  const existing = state.carts.find((cart) => cart.organizationId === business.organizationId);
  const lines = existing?.lines ?? [];
  const current = lines.find((item) => item.variantId === line.variantId);
  if (current === undefined && lines.length >= MAX_LINES_PER_ORDER) return state;
  const nextQuantity = clampQuantity((current?.quantity ?? 0) + quantity);
  const nextLines =
    current === undefined
      ? [...lines, { ...line, quantity: nextQuantity }]
      : lines.map((item) =>
          item.variantId === line.variantId ? { ...item, ...line, quantity: nextQuantity } : item,
        );
  return replaceCart(state, {
    ...business,
    lines: nextLines.filter((item) => item.quantity > 0),
  });
}

/** Sets a line's quantity; zero removes it, and an empty business cart disappears. */
export function setQuantity(
  state: CartState,
  organizationId: string,
  variantId: string,
  quantity: number,
): CartState {
  const cart = state.carts.find((existing) => existing.organizationId === organizationId);
  if (cart === undefined) return state;
  const next = clampQuantity(quantity);
  return replaceCart(state, {
    ...cart,
    lines: cart.lines
      .map((line) => (line.variantId === variantId ? { ...line, quantity: next } : line))
      .filter((line) => line.quantity > 0),
  });
}

export function clearBusiness(state: CartState, organizationId: string): CartState {
  return { carts: state.carts.filter((cart) => cart.organizationId !== organizationId) };
}

export function cartFor(state: CartState, organizationId: string): BusinessCart | null {
  return state.carts.find((cart) => cart.organizationId === organizationId) ?? null;
}

/** Units across every business (the cart badge). */
export function itemCount(state: CartState): number {
  return state.carts.reduce(
    (total, cart) => total + cart.lines.reduce((sum, line) => sum + line.quantity, 0),
    0,
  );
}

/** Exact subtotal in minor units (bigint), before tax and delivery the server adds. */
export function cartSubtotal(cart: BusinessCart): Money {
  const currency = cart.lines[0]?.unitPrice.currency ?? 'INR';
  return Money.sum(
    cart.lines.map((line) => Money.fromJSON(line.unitPrice).multiply(line.quantity)),
    currency,
  );
}
