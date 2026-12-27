'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { cartReducer, cartStorageKey, emptyCart, parseStoredCart, type Cart, type CartAction } from '../model/cart';

/**
 * The storefront carts as an external store over `localStorage` (one cart per business), read with
 * `useSyncExternalStore` so every component showing the cart agrees, other tabs stay in sync
 * (`storage` events) and the server render starts from an empty cart. Storage may be unavailable
 * (private mode, quota): the cart then lives in memory for the page's lifetime.
 */
const carts = new Map<string, Cart>();
const serverCarts = new Map<string, Cart>();
const listeners = new Set<() => void>();

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function read(slug: string): Cart {
  const cached = carts.get(slug);
  if (cached) return cached;
  let raw: string | null = null;
  try {
    raw = storage()?.getItem(cartStorageKey(slug)) ?? null;
  } catch {
    raw = null;
  }
  const cart = parseStoredCart(raw, slug);
  carts.set(slug, cart);
  return cart;
}

function emit(): void {
  for (const listener of listeners) listener();
}

function onStorage(event: StorageEvent): void {
  if (!event.key?.startsWith('pravah.cart.')) return;
  carts.clear();
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', onStorage);
  };
}

export function dispatchCart(slug: string, action: CartAction): void {
  const next = cartReducer(read(slug), action);
  carts.set(slug, next);
  try {
    storage()?.setItem(cartStorageKey(slug), JSON.stringify(next));
  } catch {
    // Storage full or blocked: keep the in-memory cart.
  }
  emit();
}

function serverCart(slug: string): Cart {
  const existing = serverCarts.get(slug);
  if (existing) return existing;
  const cart = emptyCart(slug);
  serverCarts.set(slug, cart);
  return cart;
}

export function useCart(slug: string): readonly [Cart, (action: CartAction) => void] {
  const cart = useSyncExternalStore(
    subscribe,
    () => read(slug),
    () => serverCart(slug),
  );
  const dispatch = useCallback((action: CartAction) => dispatchCart(slug, action), [slug]);
  return [cart, dispatch] as const;
}
