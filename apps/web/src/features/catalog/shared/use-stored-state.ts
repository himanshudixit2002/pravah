'use client';

import { useSyncExternalStore } from 'react';

/**
 * A per-browser preference in `localStorage` (column choices, collapsed tree nodes), read through
 * `useSyncExternalStore` so the server render and hydration use the fallback and the stored value
 * takes over right after, without a hydration mismatch. Storage failures (private mode) fall back.
 */
const CHANGE_EVENT = 'pravah:stored-state';

function subscribe(callback: () => void): () => void {
  window.addEventListener('storage', callback);
  window.addEventListener(CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(CHANGE_EVENT, callback);
  };
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function useStoredState<T>(
  key: string,
  fallback: T,
  parse: (raw: string) => T | null,
): readonly [T, (next: T) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null,
  );
  const value = raw === null ? fallback : (parse(raw) ?? fallback);
  const setValue = (next: T) => {
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      return;
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  };
  return [value, setValue] as const;
}

/** Parses a JSON object of booleans (`{ "stock": false }`), or `null` when it is anything else. */
export function parseFlags(raw: string): Record<string, boolean> | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    const flags: Record<string, boolean> = {};
    for (const [key, flag] of Object.entries(value)) {
      if (typeof flag === 'boolean') flags[key] = flag;
    }
    return flags;
  } catch {
    return null;
  }
}
