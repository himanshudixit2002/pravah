'use client';

import { useCallback, useSyncExternalStore } from 'react';

function subscribeTo(query: string, onChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
  const list = window.matchMedia(query);
  list.addEventListener('change', onChange);
  return () => list.removeEventListener('change', onChange);
}

/**
 * Subscribes to a CSS media query. Renders `serverFallback` on the server and during hydration so
 * markup never mismatches.
 */
export function useMediaQuery(query: string, serverFallback = false): boolean {
  const subscribe = useCallback((onChange: () => void) => subscribeTo(query, onChange), [query]);
  const getSnapshot = useCallback(
    () =>
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia(query).matches
        : serverFallback,
    [query, serverFallback],
  );
  const getServerSnapshot = useCallback(() => serverFallback, [serverFallback]);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export const PREFERS_REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
export const PREFERS_DARK_QUERY = '(prefers-color-scheme: dark)';

/** `true` when the OS asks for reduced motion. Server renders assume full motion is acceptable. */
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery(PREFERS_REDUCED_MOTION_QUERY);
}
