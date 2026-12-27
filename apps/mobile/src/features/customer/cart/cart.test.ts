import { InMemoryKeyValueStorage } from '@/lib/key-value-storage';
import { ORG_A, ORG_B } from '../testing/fixtures';
import {
  addToCart,
  cartFor,
  cartSubtotal,
  clearBusiness,
  EMPTY_CART,
  itemCount,
  MAX_LINE_QUANTITY,
  setQuantity,
  type CartBusiness,
} from './cart';
import { CART_STORAGE_KEY, CartStore } from './cart-store';

const chai: CartBusiness = {
  organizationId: ORG_A,
  businessSlug: 'chai-point',
  businessName: 'Chai Point',
  orderingMode: 'pay_at_store_or_delivery',
};
const biryani: CartBusiness = {
  organizationId: ORG_B,
  businessSlug: 'biryani-house',
  businessName: 'Biryani House',
  orderingMode: 'pay_online',
};

const VARIANT_1 = '81111111-1111-4111-8111-111111111111';
const VARIANT_2 = '82222222-2222-4222-8222-222222222222';
const PRODUCT = '90000000-0000-4000-8000-000000000000';

function line(variantId: string, paise: number) {
  return {
    variantId,
    productId: PRODUCT,
    productSlug: 'masala-chai',
    name: 'Masala chai',
    variantName: null,
    imageUrl: null,
    unitPrice: { amount: String(paise), currency: 'INR' as const },
  };
}

describe('cart', () => {
  it('keeps one cart per business and merges the same variant', () => {
    let state = addToCart(EMPTY_CART, chai, line(VARIANT_1, 2500), 2);
    state = addToCart(state, chai, line(VARIANT_1, 2500), 1);
    state = addToCart(state, chai, line(VARIANT_2, 1000), 1);
    state = addToCart(state, biryani, line(VARIANT_1, 25000), 1);

    expect(cartFor(state, ORG_A)?.lines.map((item) => [item.variantId, item.quantity])).toEqual([
      [VARIANT_1, 3],
      [VARIANT_2, 1],
    ]);
    expect(itemCount(state)).toBe(5);
    expect(state.carts).toHaveLength(2);
  });

  it('computes the subtotal exactly in paise', () => {
    const state = addToCart(addToCart(EMPTY_CART, chai, line(VARIANT_1, 2999), 3), chai, line(VARIANT_2, 1), 1);
    const cart = cartFor(state, ORG_A);
    expect(cart === null ? null : cartSubtotal(cart).toJSON()).toEqual({ amount: '8998', currency: 'INR' });
  });

  it('clamps quantities, removes lines at zero and drops empty carts', () => {
    let state = addToCart(EMPTY_CART, chai, line(VARIANT_1, 100), 500);
    expect(cartFor(state, ORG_A)?.lines[0]?.quantity).toBe(MAX_LINE_QUANTITY);
    state = setQuantity(state, ORG_A, VARIANT_1, 0);
    expect(cartFor(state, ORG_A)).toBeNull();
    expect(setQuantity(state, ORG_B, VARIANT_1, 3)).toBe(state);
  });

  it('clears one business after its order is placed', () => {
    const state = addToCart(addToCart(EMPTY_CART, chai, line(VARIANT_1, 100), 1), biryani, line(VARIANT_2, 100), 1);
    expect(clearBusiness(state, ORG_A).carts.map((cart) => cart.organizationId)).toEqual([ORG_B]);
  });
});

describe('CartStore', () => {
  it('persists edits, restores them, and drops a corrupt snapshot', async () => {
    const storage = new InMemoryKeyValueStorage();
    const store = new CartStore(storage);
    await store.load();
    store.update((state) => addToCart(state, chai, line(VARIANT_1, 2500), 2));
    await Promise.resolve();

    const restored = new CartStore(storage);
    await restored.load();
    expect(itemCount(restored.getSnapshot())).toBe(2);

    await storage.setItem(CART_STORAGE_KEY, '{"carts":[{"organizationId":"not-a-uuid"}]}');
    const corrupt = new CartStore(storage);
    await corrupt.load();
    expect(corrupt.getSnapshot()).toBe(EMPTY_CART);
  });

  it('notifies subscribers and clears storage on sign-out', async () => {
    const storage = new InMemoryKeyValueStorage();
    const store = new CartStore(storage);
    const listener = jest.fn();
    const unsubscribe = store.subscribe(listener);
    await store.load();
    store.update((state) => addToCart(state, chai, line(VARIANT_1, 100), 1));
    expect(listener).toHaveBeenCalledTimes(1);

    await store.clear();
    expect(store.getSnapshot()).toBe(EMPTY_CART);
    expect(await storage.getItem(CART_STORAGE_KEY)).toBeNull();
    unsubscribe();
  });
});
