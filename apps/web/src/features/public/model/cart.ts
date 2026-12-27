import { Money, type MoneyJson } from '@pravah/kernel';
import { z } from 'zod';

/**
 * The storefront cart: one per business, kept in the browser until checkout hands it to the
 * orders module (`PlaceOrder`), which re-prices every line from the catalog. Prices here are only
 * for display; nothing the browser sends is trusted as a price.
 */
export const CART_MAX_LINES = 50;
export const CART_MAX_QUANTITY = 99;

export interface CartLine {
  readonly productId: string;
  readonly variantId: string | null;
  readonly name: string;
  /** "Large · Red", or null for products without variants. */
  readonly variantLabel: string | null;
  readonly unitPrice: MoneyJson;
  readonly quantity: number;
}

export interface Cart {
  readonly businessSlug: string;
  readonly lines: readonly CartLine[];
}

export type CartAction =
  | { readonly type: 'add'; readonly line: CartLine }
  | { readonly type: 'setQuantity'; readonly productId: string; readonly variantId: string | null; readonly quantity: number }
  | { readonly type: 'remove'; readonly productId: string; readonly variantId: string | null }
  | { readonly type: 'clear' }
  | { readonly type: 'replace'; readonly cart: Cart };

function sameLine(line: Pick<CartLine, 'productId' | 'variantId'>, productId: string, variantId: string | null): boolean {
  return line.productId === productId && line.variantId === variantId;
}

function clampQuantity(quantity: number): number {
  if (!Number.isFinite(quantity)) return 1;
  return Math.min(CART_MAX_QUANTITY, Math.max(0, Math.trunc(quantity)));
}

export function emptyCart(businessSlug: string): Cart {
  return { businessSlug, lines: [] };
}

export function cartReducer(cart: Cart, action: CartAction): Cart {
  switch (action.type) {
    case 'add': {
      const { line } = action;
      const existing = cart.lines.find((candidate) => sameLine(candidate, line.productId, line.variantId));
      if (existing) {
        return cartReducer(cart, {
          type: 'setQuantity',
          productId: line.productId,
          variantId: line.variantId,
          quantity: existing.quantity + line.quantity,
        });
      }
      if (cart.lines.length >= CART_MAX_LINES) return cart;
      const quantity = clampQuantity(line.quantity);
      return quantity === 0 ? cart : { ...cart, lines: [...cart.lines, { ...line, quantity }] };
    }
    case 'setQuantity': {
      const quantity = clampQuantity(action.quantity);
      if (quantity === 0) return cartReducer(cart, { type: 'remove', productId: action.productId, variantId: action.variantId });
      return {
        ...cart,
        lines: cart.lines.map((line) =>
          sameLine(line, action.productId, action.variantId) ? { ...line, quantity } : line,
        ),
      };
    }
    case 'remove':
      return {
        ...cart,
        lines: cart.lines.filter((line) => !sameLine(line, action.productId, action.variantId)),
      };
    case 'clear':
      return emptyCart(cart.businessSlug);
    case 'replace':
      return action.cart.businessSlug === cart.businessSlug ? action.cart : cart;
  }
}

export function cartItemCount(cart: Cart): number {
  return cart.lines.reduce((sum, line) => sum + line.quantity, 0);
}

/** The display subtotal in the cart's currency (INR when empty). */
export function cartSubtotal(cart: Cart): MoneyJson {
  const currency = cart.lines[0]?.unitPrice.currency ?? 'INR';
  return Money.sum(
    cart.lines.map((line) => Money.fromJSON(line.unitPrice).multiply(line.quantity)),
    currency,
  ).toJSON();
}

const MoneyJsonSchema = z.object({ amount: z.string().regex(/^\d+$/), currency: z.string().length(3) });

const StoredCartSchema = z.object({
  businessSlug: z.string().min(1).max(60),
  lines: z
    .array(
      z.object({
        productId: z.string().min(1).max(64),
        variantId: z.string().min(1).max(64).nullable(),
        name: z.string().min(1).max(200),
        variantLabel: z.string().max(200).nullable(),
        unitPrice: MoneyJsonSchema,
        quantity: z.number().int().min(1).max(CART_MAX_QUANTITY),
      }),
    )
    .max(CART_MAX_LINES),
});

export function cartStorageKey(businessSlug: string): string {
  return `pravah.cart.${businessSlug}`;
}

/** Reads a stored cart; anything malformed, foreign or mixed-currency becomes an empty cart. */
export function parseStoredCart(raw: string | null, businessSlug: string): Cart {
  if (!raw) return emptyCart(businessSlug);
  try {
    const parsed = StoredCartSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || parsed.data.businessSlug !== businessSlug) return emptyCart(businessSlug);
    const currencies = new Set(parsed.data.lines.map((line) => line.unitPrice.currency));
    return currencies.size > 1 ? emptyCart(businessSlug) : parsed.data;
  } catch {
    return emptyCart(businessSlug);
  }
}
