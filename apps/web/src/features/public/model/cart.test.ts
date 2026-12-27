import { describe, expect, it } from 'vitest';
import {
  CART_MAX_QUANTITY,
  cartItemCount,
  cartReducer,
  cartStorageKey,
  cartSubtotal,
  emptyCart,
  parseStoredCart,
  type CartLine,
} from './cart';

const chai: CartLine = {
  productId: 'p-chai',
  variantId: null,
  name: 'Masala chai',
  variantLabel: null,
  unitPrice: { amount: '4000', currency: 'INR' },
  quantity: 2,
};
const kurtaLarge: CartLine = {
  productId: 'p-kurta',
  variantId: 'v-l',
  name: 'Cotton kurta',
  variantLabel: 'L',
  unitPrice: { amount: '129900', currency: 'INR' },
  quantity: 1,
};

describe('cart', () => {
  it('adds lines and merges repeats of the same product and variant', () => {
    let cart = cartReducer(emptyCart('chai-point'), { type: 'add', line: chai });
    cart = cartReducer(cart, { type: 'add', line: { ...chai, quantity: 3 } });
    cart = cartReducer(cart, { type: 'add', line: kurtaLarge });
    cart = cartReducer(cart, { type: 'add', line: { ...kurtaLarge, variantId: 'v-m', variantLabel: 'M' } });
    expect(cart.lines.map((line) => [line.productId, line.variantId, line.quantity])).toEqual([
      ['p-chai', null, 5],
      ['p-kurta', 'v-l', 1],
      ['p-kurta', 'v-m', 1],
    ]);
    expect(cartItemCount(cart)).toBe(7);
  });

  it('clamps quantities and removes a line set to zero', () => {
    let cart = cartReducer(emptyCart('chai-point'), { type: 'add', line: chai });
    cart = cartReducer(cart, { type: 'setQuantity', productId: 'p-chai', variantId: null, quantity: 500 });
    expect(cart.lines[0]?.quantity).toBe(CART_MAX_QUANTITY);
    cart = cartReducer(cart, { type: 'setQuantity', productId: 'p-chai', variantId: null, quantity: 0 });
    expect(cart.lines).toEqual([]);
  });

  it('computes the subtotal exactly in minor units', () => {
    let cart = cartReducer(emptyCart('chai-point'), { type: 'add', line: chai });
    cart = cartReducer(cart, { type: 'add', line: kurtaLarge });
    expect(cartSubtotal(cart)).toEqual({ amount: '137900', currency: 'INR' });
    expect(cartSubtotal(emptyCart('x'))).toEqual({ amount: '0', currency: 'INR' });
  });

  it('clears, and ignores a replacement cart from another business', () => {
    const cart = cartReducer(emptyCart('chai-point'), { type: 'add', line: chai });
    expect(cartReducer(cart, { type: 'clear' }).lines).toEqual([]);
    expect(cartReducer(cart, { type: 'replace', cart: { businessSlug: 'other', lines: [] } })).toBe(cart);
  });

  it('restores a stored cart and discards anything malformed or foreign', () => {
    const stored = JSON.stringify({ businessSlug: 'chai-point', lines: [chai] });
    expect(parseStoredCart(stored, 'chai-point').lines).toEqual([chai]);
    expect(parseStoredCart(stored, 'glow-salon').lines).toEqual([]);
    expect(parseStoredCart('{not json', 'chai-point').lines).toEqual([]);
    expect(parseStoredCart(JSON.stringify({ businessSlug: 'chai-point', lines: [{ ...chai, quantity: -1 }] }), 'chai-point').lines).toEqual([]);
    const mixed = JSON.stringify({
      businessSlug: 'chai-point',
      lines: [chai, { ...kurtaLarge, unitPrice: { amount: '100', currency: 'USD' } }],
    });
    expect(parseStoredCart(mixed, 'chai-point').lines).toEqual([]);
    expect(cartStorageKey('chai-point')).toBe('pravah.cart.chai-point');
  });
});
