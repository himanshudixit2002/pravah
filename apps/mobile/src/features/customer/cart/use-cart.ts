import { createContext, use, useEffect, useSyncExternalStore } from 'react';
import { asyncKeyValueStorage } from '@/lib/key-value-storage';
import { useAuth } from '@/providers/AuthProvider';
import { type CartState } from './cart';
import { CartStore } from './cart-store';

let appCart: CartStore | null = null;

/** The app's one cart, created on first use (no work at import time). */
function defaultCartStore(): CartStore {
  appCart ??= new CartStore(asyncKeyValueStorage);
  return appCart;
}

/** Tests pass their own store; the app uses the shared one. */
export const CartStoreContext = createContext<CartStore | null>(null);

export function useCartStore(): CartStore {
  return use(CartStoreContext) ?? defaultCartStore();
}

export function useCart(): { readonly cart: CartState; readonly store: CartStore } {
  const store = useCartStore();
  const cart = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return { cart, store };
}

/** Empties the cart before sign-out completes, so the next person on this phone starts clean. */
export function useCartSignOutCleanup(): void {
  const store = useCartStore();
  const { addSignOutTask } = useAuth();
  useEffect(() => addSignOutTask(() => store.clear()), [addSignOutTask, store]);
}
