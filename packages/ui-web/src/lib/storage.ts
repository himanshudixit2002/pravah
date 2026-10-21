/**
 * Tiny synchronous key-value port so persisted UI preferences (theme, sidebar state) can be backed
 * by localStorage, cookies or memory without the component knowing which.
 */
export interface StorageAdapter {
  get: (key: string) => string | null;
  set: (key: string, value: string) => void;
  remove?: (key: string) => void;
}

export function memoryStorage(initial: Record<string, string> = {}): StorageAdapter {
  const map = new Map(Object.entries(initial));
  return {
    get: (key) => map.get(key) ?? null,
    set: (key, value) => {
      map.set(key, value);
    },
    remove: (key) => {
      map.delete(key);
    },
  };
}

/** Falls back to memory when storage is unavailable (private mode, SSR, blocked site data). */
export function localStorageAdapter(): StorageAdapter {
  const fallback = memoryStorage();
  const read = (): Storage | null => {
    try {
      return typeof window === 'undefined' ? null : window.localStorage;
    } catch {
      return null;
    }
  };
  return {
    get: (key) => {
      try {
        return read()?.getItem(key) ?? fallback.get(key);
      } catch {
        return fallback.get(key);
      }
    },
    set: (key, value) => {
      fallback.set(key, value);
      try {
        read()?.setItem(key, value);
      } catch {
        // Storage quota or privacy mode: the in-memory copy keeps the session consistent.
      }
    },
    remove: (key) => {
      fallback.remove?.(key);
      try {
        read()?.removeItem(key);
      } catch {
        // Same reasoning as `set`.
      }
    },
  };
}
